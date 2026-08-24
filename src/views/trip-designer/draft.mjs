/**
 * TripDesignerView draft loading/hydration.
 * Extracted from TripDesignerView.mjs.
 */

import { getState, setState, setFields, DESIGNER_DRAFT_KEY } from './state.mjs';
import { tdActivityAvailable, tdFirstAvailableActivity, tdHasCustomActivity, tdLoadCustomActivity, tdApplyCustomActivity } from './renderers.mjs';

/**
 * Load most recent draft from localStorage.
 * @param {Element} canvasEl - Canvas element
 * @returns {void}
 */
export function tdLoadMostRecentDraft(canvasEl) {
  if (!canvasEl) return;
  
  const draft = loadDraft();
  if (!draft) return;
  
  // Apply draft to state
  setState(draft);
  
  // Update UI
  applyDraftToUI(canvasEl, draft);
}

/**
 * Load draft from localStorage.
 * @returns {Object|null} Draft state
 */
export function loadDraft() {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  
  try {
    const raw = localStorage.getItem(DESIGNER_DRAFT_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (_) {
    return null;
  }
}

/**
 * Apply draft to UI.
 * @param {Element} canvasEl - Canvas element
 * @param {Object} draft - Draft state
 * @returns {void}
 */
function applyDraftToUI(canvasEl, draft) {
  if (!canvasEl || !draft) return;
  
  // Update pills
  Object.keys(draft).forEach(field => {
    const value = draft[field];
    if (value !== undefined && value !== null && value !== '') {
      const pillText = canvasEl.querySelector(`#td-pill-${field}-text`);
      if (pillText) {
        pillText.textContent = value;
        pillText.classList.remove('empty');
      }
      const hidden = canvasEl.querySelector(`#td-${field}`);
      if (hidden) hidden.value = value;
    }
  });
  
  // Update activity selection
  if (draft.activity) {
    canvasEl.querySelectorAll('.td-activity-opt').forEach(opt => {
      const active = opt.dataset.activity === draft.activity;
      tdSetActive(opt, active);
    });
  }
  
  // Update when chips
  if (draft.startDate) {
    // Would set appropriate when chip
  }
  if (draft.durationDays) {
    // Would set appropriate duration chip
  }
  
  // Update details
  if (draft.tripName) {
    const nameInput = canvasEl.querySelector('#td-trip-name');
    if (nameInput) nameInput.value = draft.tripName;
  }
  if (draft.distance) {
    const pill = canvasEl.querySelector('#td-distance-pill-val');
    if (pill) pill.textContent = `${draft.distance} km`;
  }
  if (draft.notes) {
    const notesInput = canvasEl.querySelector('#td-notes');
    if (notesInput) notesInput.value = draft.notes;
  }
  
  // Refresh
  tdRefreshRequiredAttention(canvasEl, draft);
  tdRefreshNextStep(canvasEl, draft);
  tdRefreshSectionPeeks(canvasEl, draft);
  tdRefreshEnvironmentPreview(canvasEl, draft);
}

/**
 * Hydrate inspiration draft (from inspiration flow).
 * @param {Element} canvasEl - Canvas element
 * @returns {void}
 */
export function tdHydrateInspirationDraft(canvasEl) {
  if (!canvasEl) return;
  
  // Check for inspiration draft in localStorage
  if (typeof window === 'undefined' || !window.localStorage) return;
  
  try {
    const raw = localStorage.getItem('td_inspiration_draft');
    if (!raw) return;
    
    const draft = JSON.parse(raw);
    if (!draft || !draft.location) return;
    
    // Apply inspiration draft
    setFields({
      origin: draft.location.name || 'Current Location',
      destination: draft.destination || '',
      activity: draft.activity || tdFirstAvailableActivity(),
      intensity: draft.intensity || 'mod',
      crew: draft.crew || 'solo',
      startDate: draft.startDate || '',
      durationDays: draft.durationDays || 1,
      forecastSource: 'live',
    });
    
    applyDraftToUI(canvasEl, getState());
    
    // Clear inspiration draft
    localStorage.removeItem('td_inspiration_draft');
    
  } catch (_) {}
}

/**
 * Hydrate edit draft (from editing existing trip).
 * @param {Element} canvasEl - Canvas element
 * @returns {void}
 */
export function tdHydrateEditDraft(canvasEl) {
  if (!canvasEl) return;
  
  // Check for edit draft in localStorage
  if (typeof window === 'undefined' || !window.localStorage) return;
  
  try {
    const raw = localStorage.getItem('td_edit_draft');
    if (!raw) return;
    
    const draft = JSON.parse(raw);
    if (!draft) return;
    
    // Apply edit draft
    setState(draft);
    applyDraftToUI(canvasEl, draft);
    
    // Clear edit draft
    localStorage.removeItem('td_edit_draft');
    
  } catch (_) {}
}

/**
 * Map inspiration activity label to designer activity.
 * @param {string} label - Inspiration label
 * @returns {string} Designer activity
 */
export function tdMapInspirationActivity(label) {
  if (!label) return tdFirstAvailableActivity();
  
  const map = {
    'hiking': 'hike',
    'walking': 'walk',
    'running': 'run',
    'cycling': 'cycle',
    'trail running': 'run',
    'mountaineering': 'hike',
    'backpacking': 'hike',
  };
  
  return map[label.toLowerCase()] || tdFirstAvailableActivity();
}

/**
 * Hydrate custom pack from state.
 * @param {Element} canvasEl - Canvas element
 * @param {Object} state - Form state
 * @returns {void}
 */
export function tdHydrateCustomPack(canvasEl, state) {
  if (!canvasEl || !state) return;
  
  if (state.activity === 'custom' && state.customActivity) {
    const customOpt = canvasEl.querySelector('.td-activity-opt-custom');
    if (customOpt) {
      customOpt.querySelector('#td-custom-activity-label').textContent = state.customActivity.name;
      customOpt.querySelector('#td-custom-activity-al').textContent = state.customActivity.intensity;
      customOpt.querySelector('#td-custom-activity-al').hidden = false;
      tdSetActive(customOpt, true);
    }
  }
}

/**
 * Restore radio group selection.
 * @param {Element} canvasEl - Canvas element
 * @param {string} selector - Selector for radio buttons
 * @param {string} attr - Attribute to match (e.g., 'data-activity')
 * @param {string} value - Value to select
 * @returns {void}
 */
export function tdRestoreRadioGroup(canvasEl, selector, attr, value) {
  if (!canvasEl || !value) return;
  
  const opts = canvasEl.querySelectorAll(selector);
  if (!opts || !opts.length) return;
  
  opts.forEach(opt => {
    const v = opt.getAttribute(attr);
    tdSetActive(opt, v === value);
  });
}

// Re-export custom activity functions
export { tdLoadCustomActivity, tdApplyCustomActivity, tdHasCustomActivity } from './renderers.mjs';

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

/**
 * Refresh required attention.
 * @param {Element} canvasEl - Canvas element
 * @param {Object} state - Form state
 * @returns {void}
 */
function tdRefreshRequiredAttention(canvasEl, state) {
  // Would call the form module's function
}

/**
 * Refresh next step.
 * @param {Element} canvasEl - Canvas element
 * @param {Object} state - Form state
 * @returns {void}
 */
function tdRefreshNextStep(canvasEl, state) {
  // Would call the form module's function
}

/**
 * Refresh section peeks.
 * @param {Element} canvasEl - Canvas element
 * @param {Object} state - Form state
 * @returns {void}
 */
function tdRefreshSectionPeeks(canvasEl, state) {
  // Would call the form module's function
}

/**
 * Refresh environment preview.
 * @param {Element} canvasEl - Canvas element
 * @param {Object} state - Form state
 * @returns {void}
 */
function tdRefreshEnvironmentPreview(canvasEl, state) {
  // Would call the weather module's function
}