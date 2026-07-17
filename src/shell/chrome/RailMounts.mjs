/**
 * RailMounts.mjs — P1.3 PR-N — left rail mount function.
 * ======================================================
 *
 * Registers the left-rail chrome with the shell registry. Per the §7
 * spec: "Rail icons route to the existing modals (no behavior change
 * yet)" — the 4 tab buttons activate the existing tab/modal system via
 * `window.globalSwitchMainTab(tabId)` which already lives in the
 * legacy tab handlers. Canvas re-mount per tab (the real shell-rail
 * affordance) is deferred to P2.1 / P3.1 / P4.1.
 *
 * Mount function flow:
 *   1. Set the slot's innerHTML to the rail markup (string template —
 *      greppable + testable).
 *   2. Wire each button's onClick → `globalSwitchMainTab(tabId)`. The
 *      legacy function was the canonical entry point for tab switching
 *      pre-P1.3 — using it here means the rail activates the EXACT
 *      same flow the legacy 5-tab result view used, so behavior is
 *      unchanged.
 *   3. Subscribe to `globalShellMode.onChange()` so the rail updates
 *      its selected-tab indicator if mode flips (defer — only matters
 *      when P4.1 wires the canvas swap; for P1.3 we leave the
 *      active rail tab stable across mode flips to match the spec's
 *      "no behavior change" intent).
 *
 * NO `import` statements — references to globalShellRegistry +
 * globalShellMode go via `window.*` because the GAS include pipeline
 * inlines every .mjs into a single `<script type="module">` block in
 * src/views/index-shell.html (see src/shell/README.md "Known Gotcha").
 *
 * Tests: src/shell/shell.tests.js (groups 21–25)
 */

// Tab catalogue — single source of truth for the rail's 4 icons.
// Order matters: this is the vertical display order in the rail.
// `id` matches the legacy globalSwitchMainTab(tabId) parameter.
const RAIL_TABS = [
  { id: 'briefing', icon: '📊', label: 'Briefing' },
  { id: 'gear',     icon: '🎒', label: 'Gear'     },
  { id: 'journal',  icon: '📓', label: 'Journal'  },
  { id: 'ready',    icon: '✅', label: 'Ready'    },
];

// Default active tab — used when no persistence is present (matches
// the legacy trip-flow's first tab = briefing). Per the same "no
// behavior change" spec, this is hard-coded for P1.3; P2.1 lifts it
// into the legacy-trip-state restore pipeline.
const DEFAULT_ACTIVE_TAB = 'briefing';

// localStorage key for P1.3-floor persistence. Same naming scheme as
// the existing `td_shell_mode` / `td_shell_v2` keys (see ShellMode +
// globalMountShell for the contract).
const ACTIVE_TAB_KEY = 'td_rail_active';

// Legacy localStorage key — ResultDisplayView wrote `last_active_tab`
// when users switched tabs pre-P1.3. Reading it preserves the user's
// last visited tab on first load after migrating to the shell.
const LEGACY_TAB_KEY = 'last_active_tab';

/**
 * Read the active tab from URL `?tab=<id>` > localStorage (new key) >
 * localStorage (legacy `last_active_tab`) > DEFAULT.
 * Mirrors ShellMode.check() shape so the two state machines feel
 * uniform to a new reader.
 * @returns {string} the resolved active tab id
 */
function resolveActiveTab() {
  if (typeof window === 'undefined') return DEFAULT_ACTIVE_TAB;
  try {
    const urlParams = new URLSearchParams(window.location.search);
    const urlTab = urlParams.get('tab');
    if (urlTab && RAIL_TABS.some(t => t.id === urlTab)) {
      try { window.localStorage.setItem(ACTIVE_TAB_KEY, urlTab); } catch (_) {}
      return urlTab;
    }
  } catch (_) { /* URLSearchParams can throw in weird sandbox environments */ }
  try {
    const stored = window.localStorage.getItem(ACTIVE_TAB_KEY);
    if (stored && RAIL_TABS.some(t => t.id === stored)) return stored;
    // Legacy: returning users (who never wrote `td_rail_active`) land on
    // their actual last tab from the pre-P1.3 view, not the hard-coded
    // briefing default. Mirror the read into the new key so subsequent
    // reloads hit the fast path.
    const legacy = window.localStorage.getItem(LEGACY_TAB_KEY);
    if (legacy && RAIL_TABS.some(t => t.id === legacy)) {
      try { window.localStorage.setItem(ACTIVE_TAB_KEY, legacy); } catch (_) {}
      return legacy;
    }
  } catch (_) { /* localStorage may be unavailable */ }
  return DEFAULT_ACTIVE_TAB;
}

/**
 * Persist the active tab so the rail is sticky across reloads.
 * Graceful fallback if localStorage is unavailable (private browsing,
 * storage quota, etc).
 * @param {string} tabId
 */
function persistActiveTab(tabId) {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(ACTIVE_TAB_KEY, tabId);
    }
  } catch (_) { /* localStorage may be unavailable */ }
}

/**
 * Activate a tab — sets aria-selected="true" on the chosen button +
 * "false" on the others. Pure DOM mutation; no bus event for P1.3
 * (canvas re-mount lands in P2/P3/P4).
 * @param {HTMLElement} container - the #shell-rail node
 * @param {string} tabId - the chosen tab id (must be a RAIL_TABS entry)
 */
function setActiveTab(container, tabId) {
  if (!container || !tabId) return;
  const buttons = container.querySelectorAll('.rail-tab');
  for (const btn of buttons) {
    const isActive = btn.dataset.tab === tabId;
    btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
  }
}

/**
 * Rail mount: vertical 4-button tablist. Click handlers route to the
 * legacy globalSwitchMainTab(tabId) so P1.3 ships visual + wiring
 * without changing user-visible behavior.
 */
function globalMountRail(container) {
  if (!container) return;

  // Build the inner tablist once via string template (greppable +
  // testable + matches the ChromeMounts pattern).
  const tabsHtml = RAIL_TABS.map((tab) => `
    <li role="presentation">
      <button
        type="button"
        role="tab"
        class="rail-tab"
        data-tab="${tab.id}"
        aria-selected="${tab.id === DEFAULT_ACTIVE_TAB ? 'true' : 'false'}"
        tabindex="${tab.id === DEFAULT_ACTIVE_TAB ? '0' : '-1'}"
        title="${tab.label}"
      >
        <span aria-hidden="true">${tab.icon}</span>
        <span class="rail-tab-label">${tab.label}</span>
      </button>
    </li>
  `).join('');

  container.innerHTML = `
    <div class="rail-inner">
      <ul class="rail-tablist" role="tablist" aria-label="Workspace navigation (Briefing · Gear · Journal · Ready)">
        ${tabsHtml}
      </ul>
    </div>
  `;

  // Wire click handlers — route to the legacy tab-switcher so existing
  // modal-opener behavior is preserved verbatim (the §7 "no behavior
  // change yet" contract). Falls back to a no-op if globalSwitchMainTab
  // is not on window (e.g., not on the page that holds the legacy
  // handlers) — the rail's own aria-selected toggling still happens
  // so the visual state stays coherent.
  for (const tab of RAIL_TABS) {
    const btn = container.querySelector(`.rail-tab[data-tab="${tab.id}"]`);
    if (!btn) continue;
    btn.addEventListener('click', () => {
      persistActiveTab(tab.id);
      setActiveTab(container, tab.id);
      if (typeof window !== 'undefined' && typeof window.globalSwitchMainTab === 'function') {
        try { window.globalSwitchMainTab(tab.id); } catch (err) {
          // eslint-disable-next-line no-console
          console.warn(`[RailMounts] globalSwitchMainTab(${tab.id}) threw:`, err);
        }
      }
    });
  }

  // Wire keyboard navigation per the WAI-ARIA APG tabs pattern:
  // https://www.w3.org/WAI/ARIA/apg/patterns/tabs/ — roving tabindex +
  // ArrowDown / ArrowUp (with wrap) + Home / End. Each handler fires
  // the SAME persist + setActiveTab + globalSwitchMainTab flow as a
  // click so behavior is uniform across input modalities.
  const tablist = container.querySelector('.rail-tablist');
  if (tablist) {
    tablist.addEventListener('keydown', (event) => {
      const currentTab = resolveActiveTab();
      const currentIdx = RAIL_TABS.findIndex(t => t.id === currentTab);
      let nextIdx = currentIdx;
      switch (event.key) {
        case 'ArrowDown': nextIdx = (currentIdx + 1) % RAIL_TABS.length; break;
        case 'ArrowUp':   nextIdx = (currentIdx - 1 + RAIL_TABS.length) % RAIL_TABS.length; break;
        case 'Home':      nextIdx = 0; break;
        case 'End':       nextIdx = RAIL_TABS.length - 1; break;
        default: return; // not a handled key — let it propagate
      }
      event.preventDefault();
      const nextTabId = RAIL_TABS[nextIdx].id;
      // Roving tabindex: focus target gets 0, all siblings get -1.
      for (const t of RAIL_TABS) {
        const btn = container.querySelector(`.rail-tab[data-tab="${t.id}"]`);
        if (btn) btn.setAttribute('tabindex', t.id === nextTabId ? '0' : '-1');
      }
      const nextBtn = container.querySelector(`.rail-tab[data-tab="${nextTabId}"]`);
      if (nextBtn) nextBtn.focus();
      persistActiveTab(nextTabId);
      setActiveTab(container, nextTabId);
      if (typeof window !== 'undefined' && typeof window.globalSwitchMainTab === 'function') {
        try { window.globalSwitchMainTab(nextTabId); } catch (err) {
          // eslint-disable-next-line no-console
          console.warn(`[RailMounts] globalSwitchMainTab(${nextTabId}) threw:`, err);
        }
      }
    });
  }

  // Resolve the initial active tab (URL > localStorage > default).
  // P1.3 keeps this lightweight — the canvas-re-mount effect lands in
  // P2.1 / P3.1 / P4.1 once the per-tab canvas bodies exist.
  const initialTab = resolveActiveTab();
  setActiveTab(container, initialTab);

  // P5.0-fix: mode-aware rail visibility. The 4 rail tabs (Briefing /
  // Gear / Journal / Ready) are trip-level actions that only make sense
  // when a trip is active. On dashboard + designing modes the rail
  // hides so it doesn't confuse users with irrelevant nav items.
  // Deployed mode (cyan) shows the full rail.
  function applyRailMode(mode) {
    const rail = (typeof document !== 'undefined') ? document.getElementById('shell-rail') : null;
    if (!rail) return;
    if (mode === 'deployed') {
      rail.style.display = '';
    } else {
      rail.style.display = 'none';
    }
  }
  // Apply on init so the rail matches the resolved mode on first paint.
  if (typeof window !== 'undefined' && window.globalShellMode) {
    applyRailMode(window.globalShellMode.currentMode);
    // Subscribe so future mode flips toggle visibility automatically.
    if (typeof window.globalShellMode.onChange === 'function') {
      try {
        window.globalShellMode.onChange(function (mode) {
          applyRailMode(mode);
        });
      } catch (_) { /* best-effort */ }
    }
  }
}

// Auto-register with the shell registry when this module evaluates.
// Anything that registered first (e.g., a test fixture using `has()`
// + `unregister()` to swap implementations) still wins per the
// Option C duplicate-throw contract in src/shell/registry.mjs.
if (typeof window !== 'undefined') {
  if (window.globalShellRegistry) {
    window.globalShellRegistry.register('rail', globalMountRail);
  }
  window.globalMountRail = globalMountRail;
  // Expose the tab catalogue so canvas-mount phases (P2.1 / P3.1 / P4.1)
  // can iterate the same source of truth without re-declaring it.
  window.RAIL_TABS = RAIL_TABS;
}
