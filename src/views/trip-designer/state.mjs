/**
 * TripDesignerView state management.
 * Extracted from TripDesignerView.mjs to separate state/data access from UI logic.
 */

import { TripDialedStorage } from '../../js/trip-dialed-storage.mjs';

/** Default form state shape. */
export const DEFAULT_STATE = {
  origin: '',
  destination: '',
  activity: '',
  intensity: 'moderate',
  crew: 'solo',
  startDate: '',
  startSource: 'manual',
  durationDays: 1,
  durationSource: 'manual',
  forecastSource: 'live',
  completeFields: new Set(),
};

/** localStorage key for the designer draft. */
export const DESIGNER_DRAFT_KEY = 'td_shell_designer_draft';

/** Storage adapter for the designer draft. */
const designerStorage = new TripDialedStorage('designerDraft', {
  version: 1,
  defaults: DEFAULT_STATE,
});

/**
 * Get the current form state.
 * @returns {Object} Current state
 */
export function getState() {
  return designerStorage.get();
}

/**
 * Set the entire form state.
 * @param {Object} newState - New state object
 */
export function setState(newState) {
  designerStorage.set(newState);
}

/**
 * Update a single field in the form state.
 * @param {string} field - Field name
 * @param {*} value - New value
 */
export function setField(field, value) {
  designerStorage.update({ [field]: value });
}

/**
 * Update multiple fields at once.
 * @param {Object} updates - Field updates
 */
export function setFields(updates) {
  designerStorage.update(updates);
}

/**
 * Get a specific field value.
 * @param {string} field - Field name
 * @returns {*} Field value
 */
export function getField(field) {
  const state = designerStorage.get();
  return state[field];
}

/**
 * Reset state to defaults.
 */
export function resetState() {
  designerStorage.reset();
}

/**
 * Mark a field as complete.
 * @param {string} field - Field name
 */
export function markFieldComplete(field) {
  const state = designerStorage.get();
  if (!state.completeFields) state.completeFields = new Set();
  state.completeFields.add(field);
  designerStorage.set(state);
}

/**
 * Mark a field as incomplete.
 * @param {string} field - Field name
 */
export function markFieldIncomplete(field) {
  const state = designerStorage.get();
  if (state.completeFields) {
    state.completeFields.delete(field);
    designerStorage.set(state);
  }
}

/**
 * Check if a field is marked complete.
 * @param {string} field - Field name
 * @returns {boolean}
 */
export function isFieldComplete(field) {
  const state = designerStorage.get();
  return state.completeFields?.has(field) ?? false;
}

/**
 * Get all complete fields.
 * @returns {Set<string>}
 */
export function getCompleteFields() {
  const state = designerStorage.get();
  return state.completeFields ?? new Set();
}

/**
 * Subscribe to state changes.
 * @param {Function} callback - Called with (newState, oldState)
 * @returns {Function} Unsubscribe function
 */
export function subscribe(callback) {
  return designerStorage.subscribe(callback);
}

/**
 * Check if all required fields are filled.
 * @param {Object} state - State to check
 * @returns {boolean}
 */
export function areRequiredFieldsComplete(state) {
  const REQUIRED_FIELDS = ['origin', 'activity', 'crew', 'startDate', 'durationDays', 'forecastSource'];
  return REQUIRED_FIELDS.every(f => {
    const val = state[f];
    return val !== '' && val !== null && val !== undefined;
  });
}

/**
 * Get missing required fields.
 * @param {Object} state - State to check
 * @returns {string[]} Missing field names
 */
export function getMissingRequiredFields(state) {
  const REQUIRED_FIELDS = ['origin', 'activity', 'crew', 'startDate', 'durationDays', 'forecastSource'];
  return REQUIRED_FIELDS.filter(f => {
    const val = state[f];
    return val === '' || val === null || val === undefined;
  });
}

/**
 * Persist state to localStorage (manual save).
 */
export function persistState() {
  // TripDialedStorage auto-persists on set/update
  // This is a no-op for API compatibility
}

/**
 * Load state from localStorage.
 * @returns {Object} Loaded state
 */
export function loadState() {
  return designerStorage.get();
}

export { designerStorage };