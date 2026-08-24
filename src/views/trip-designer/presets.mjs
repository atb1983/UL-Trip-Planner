/**
 * TripDesignerView preset handling.
 * Extracted from TripDesignerView.mjs to separate preset logic from UI.
 */

import { tdSetFields, getState } from './state.mjs';
import { tdFirstAvailableActivity, tdActivityAvailable } from './renderers.mjs';

/** Built-in presets. */
export const PRESETS = {
  surprise: {
    id: 'surprise',
    name: 'Surprise Me',
    description: 'Smart trip idea',
    icon: '🪄',
    apply: applySurprisePreset,
  },
  custom: {
    id: 'custom',
    name: 'Custom',
    description: 'Build from scratch',
    icon: '✨',
    apply: applyCustomPreset,
  },
};

/** Suggested presets (dynamic). */
export const SUGGESTED_PRESETS = [];

/**
 * Apply a preset to the form state.
 * @param {string} presetId - Preset ID
 * @returns {Promise<void>}
 */
export async function tdApplyPreset(presetId) {
  const preset = PRESETS[presetId];
  if (!preset) return;
  
  await preset.apply();
}

/**
 * Apply the Surprise Me preset (random trip).
 * @returns {Promise<void>}
 */
async function applySurprisePreset() {
  const state = getState();
  const activity = tdFirstAvailableActivity();
  
  // Random destination from favorites or popular spots
  const destinations = [
    { name: 'Sierra Nevada, CA', coords: '37.8797, -119.5824' },
    { name: 'White Mountains, NH', coords: '44.2584, -71.3159' },
    { name: 'Zion National Park, UT', coords: '37.2982, -113.0263' },
    { name: 'Mount Rainier, WA', coords: '46.8523, -121.7603' },
    { name: 'Great Smoky Mountains, TN', coords: '35.5628, -83.4986' },
  ];
  
  const dest = destinations[Math.floor(Math.random() * destinations.length)];
  const startDate = new Date();
  startDate.setDate(startDate.getDate() + Math.floor(Math.random() * 14) + 1);
  
  tdSetFields({
    origin: 'Current Location',
    destination: dest.name,
    activity,
    intensity: 'mod',
    crew: 'solo',
    startDate: startDate.toISOString().split('T')[0],
    startSource: 'preset',
    durationDays: Math.floor(Math.random() * 3) + 1,
    durationSource: 'preset',
    forecastSource: 'live',
  });
}

/**
 * Apply the Custom preset (clears form for manual entry).
 * @returns {void}
 */
function applyCustomPreset() {
  tdSetFields({
    origin: '',
    destination: '',
    activity: '',
    intensity: 'mod',
    crew: 'solo',
    startDate: '',
    startSource: 'manual',
    durationDays: 1,
    durationSource: 'manual',
    forecastSource: 'live',
  });
}

/**
 * Filter presets based on user preferences/availability.
 * @param {Element} canvasEl - Canvas element
 * @returns {void}
 */
export function tdFilterPresets(canvasEl) {
  if (!canvasEl) return;
  
  const presetsContainer = canvasEl.querySelector('#td-presets');
  if (!presetsContainer) return;

  // Check which activities are available
  const availableActivities = ['walk', 'hike', 'run', 'cycle'].filter(tdActivityAvailable);
  const hasCustom = tdFirstAvailableActivity() === 'custom';

  // Update preset buttons
  presetsContainer.querySelectorAll('.td-preset[data-preset]').forEach(btn => {
    const presetId = btn.dataset.preset;
    if (presetId === 'custom') {
      btn.hidden = !hasCustom;
    } else if (presetId === 'ai') {
      btn.hidden = false; // Surprise Me is always available
    }
  });

  // Update separator visibility
  const sep = canvasEl.querySelector('#td-suggested-sep');
  if (sep) {
    sep.hidden = SUGGESTED_PRESETS.length === 0;
  }
}

/**
 * Clear suggested preset selection.
 * @param {Element} canvasEl - Canvas element
 * @returns {void}
 */
export function tdClearSuggestedSelection(canvasEl) {
  if (!canvasEl) return;
  canvasEl.querySelectorAll('.suggested-preset.td-active').forEach(btn => {
    tdSetActive(btn, false);
  });
}

/**
 * Render suggested presets based on trip history/favorites.
 * @param {Element} canvasEl - Canvas element
 * @returns {void}
 */
export function tdRenderSuggestedPresets(canvasEl) {
  if (!canvasEl) return;
  const container = canvasEl.querySelector('#td-suggested-presets');
  if (!container) return;

  // This would read from trip history/favorites in production
  // For now, leave empty
  container.innerHTML = '';
}

/**
 * Wire preset popovers.
 * @param {Element} canvasEl - Canvas element
 * @returns {void}
 */
export function tdWirePresetPopovers(canvasEl) {
  if (!canvasEl) return;
  
  canvasEl.querySelectorAll('.td-preset[data-preset-info]').forEach(btn => {
    btn.addEventListener('mouseenter', () => {
      // Show popover with preset info
      const info = btn.dataset.presetInfo;
      // Popover logic would go here
    });
  });
}

/**
 * Show which quick preset was picked in the collapsed banner header.
 * @param {Element} canvasEl - Canvas element
 * @param {string} label - Preset label
 * @returns {void}
 */
export function tdShowPickedPreset(canvasEl, label) {
  if (!canvasEl) return;
  const el = canvasEl.querySelector('#td-preset-picked');
  if (!el) return;
  
  if (!label) {
    el.setAttribute('hidden', '');
    el.textContent = '';
    el.classList.remove('td-preset-picked-pop');
    tdRefreshPresetHeader(canvasEl);
    return;
  }
  
  el.textContent = label;
  el.removeAttribute('hidden');
  el.classList.remove('td-preset-picked-pop');
  void el.offsetWidth;
  el.classList.add('td-preset-picked-pop');
  tdRefreshPresetHeader(canvasEl);
}

/**
 * Refresh preset header (not set badge).
 * @param {Element} canvasEl - Canvas element
 * @returns {void}
 */
export function tdRefreshPresetHeader(canvasEl) {
  if (!canvasEl) return;
  const toggle = canvasEl.querySelector('#td-presets-toggle');
  const picked = canvasEl.querySelector('#td-preset-picked');
  const notset = canvasEl.querySelector('#td-preset-notset');
  if (!toggle || !picked || !notset) return;
  
  try {
    const collapsed = toggle.getAttribute('aria-expanded') === 'false';
    const hasPick = !picked.hasAttribute('hidden') && !!picked.textContent;
    if (collapsed && !hasPick) notset.removeAttribute('hidden');
    else notset.setAttribute('hidden', '');
  } catch (_) {}
}

/**
 * Set presets banner collapsed/expanded state.
 * @param {Element} canvasEl - Canvas element
 * @param {boolean} collapsed - Whether collapsed
 * @returns {void}
 */
export function tdSetPresetsBanner(canvasEl, collapsed) {
  if (!canvasEl) return;
  const banner = canvasEl.querySelector('#td-presets-banner');
  const toggle = canvasEl.querySelector('#td-presets-toggle');
  if (!banner || !toggle) return;
  
  const collapsedState = !!collapsed;
  toggle.setAttribute('aria-expanded', collapsedState ? 'false' : 'true');
  banner.classList.toggle('collapsed', collapsedState);
  
  if (collapsedState && banner.classList) {
    banner.classList.remove('td-presets-attention');
  }
  
  tdRefreshPresetHeader(canvasEl);
  
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('td_presets_collapsed', collapsedState ? 'true' : '');
    }
  } catch (_) {}
}

/**
 * Toggle presets banner.
 * @param {Element} canvasEl - Canvas element
 * @returns {void}
 */
export function tdTogglePresetsBanner(canvasEl) {
  if (!canvasEl) return;
  const toggle = canvasEl.querySelector('#td-presets-toggle');
  if (!toggle) return;
  tdSetPresetsBanner(canvasEl, toggle.getAttribute('aria-expanded') !== 'false');
}

/**
 * Restore presets banner state from localStorage.
 * @param {Element} canvasEl - Canvas element
 * @returns {void}
 */
export function tdRestorePresetsBannerState(canvasEl) {
  if (!canvasEl) return;
  try {
    if (typeof localStorage !== 'undefined' && localStorage.getItem('td_presets_collapsed') === 'true') {
      const banner = canvasEl.querySelector('#td-presets-banner');
      const toggle = canvasEl.querySelector('#td-presets-toggle');
      if (banner && toggle) {
        toggle.setAttribute('aria-expanded', 'false');
        banner.classList.add('collapsed');
      }
    }
  } catch (_) {}
}

/**
 * Flash presets banner (entry attention).
 * @param {Element} canvasEl - Canvas element
 * @param {Object} opts - Options
 * @returns {void}
 */
export function tdFlashPresetsBanner(canvasEl, opts = {}) {
  if (!canvasEl) return;
  const banner = canvasEl.querySelector('#td-presets-banner');
  if (!banner || !banner.classList) return;
  
  if (banner.classList.contains('collapsed')) return;
  
  banner.classList.add('td-presets-attention');
  
  if (banner._tdPresetsFlashTimer) clearTimeout(banner._tdPresetsFlashTimer);
  
  const flashMs = TD_PRESETS_FLASH_MS || 3600;
  banner._tdPresetsFlashTimer = setTimeout(() => {
    if (banner.isConnected !== false && banner.classList) {
      banner.classList.remove('td-presets-attention');
    }
  }, flashMs);
}

/**
 * Arm gate hint dismiss timer.
 * @param {Element} canvasEl - Canvas element
 * @returns {void}
 */
export function tdArmGateHintDismiss(canvasEl) {
  if (!canvasEl) return;
  const hint = canvasEl.querySelector('#td-gate-hint');
  if (hint && hint.classList) hint.classList.remove('td-gate-hint-out');
  
  if (canvasEl._tdGateHintTimer) {
    try { clearTimeout(canvasEl._tdGateHintTimer); } catch (_) {}
    canvasEl._tdGateHintTimer = null;
  }
  
  canvasEl._tdGateHintTimer = setTimeout(() => {
    canvasEl._tdGateHintTimer = null;
    const h = canvasEl.querySelector('#td-gate-hint');
    if (h && h.classList && h.isConnected !== false) h.classList.add('td-gate-hint-out');
  }, TD_GATE_HINT_DISMISS_MS || 4800);
}

/**
 * Standardized active-state toggle.
 * @param {Element} el - Element
 * @param {boolean} active - Active state
 * @param {string} attr - Attribute
 * @returns {void}
 */
function tdSetActive(el, active, attr = 'pressed') {
  if (!el) return;
  el.classList.toggle('td-active', !!active);
  el.setAttribute('aria-' + attr, active ? 'true' : 'false');
}

// Constants
export const TD_PRESETS_FLASH_MS = 3600;
export const TD_GATE_HINT_DISMISS_MS = 4800;
export const TD_PRESETS_ENTRY_FLASH_DELAY_MS = 450;