/**
 * TripDesignerView form section handling.
 * Extracted from TripDesignerView.mjs to separate form logic from UI.
 */

import { getState, setField, setFields, markFieldComplete, markFieldIncomplete, areRequiredFieldsComplete } from './state.mjs';
import { tdActivityAvailable, tdFirstAvailableActivity } from './renderers.mjs';

/** Form section IDs in order. */
export const TD_FORM_SECTION_IDS = ['#td-sec-where', '#td-sec-what', '#td-sec-who', '#td-sec-when', '#td-sec-details'];

/** Required fields (base 5 + forecastSource = 6). */
export const REQUIRED_FIELDS_BASE = ['origin', 'activity', 'crew', 'startDate', 'durationDays'];
export const REQUIRED_FIELDS = [...REQUIRED_FIELDS_BASE, 'forecastSource'];

/**
 * Check if form has any content.
 * @param {Object} state - Form state
 * @returns {boolean}
 */
export function tdHasFormContent(state) {
  if (!state) return false;
  return !!(
    state.origin ||
    state.destination ||
    state.activity ||
    state.crew !== 'solo' ||
    state.startDate ||
    state.durationDays > 1 ||
    state.notes
  );
}

/**
 * Set starting point chosen flag.
 * @param {Element} canvasEl - Canvas element
 * @param {boolean} chosen - Whether chosen
 * @param {Object} opts - Options
 * @returns {void}
 */
export function tdSetStartingPoint(canvasEl, chosen, opts = {}) {
  if (!canvasEl) return;
  canvasEl._tdStartingPointChosen = !!chosen;
  
  if (chosen) {
    canvasEl.classList.add('td-has-starting-point');
    // Collapse presets banner when starting point is chosen
    if (typeof window !== 'undefined' && window.tdSetPresetsBanner) {
      window.tdSetPresetsBanner(canvasEl, true);
    }
  } else {
    canvasEl.classList.remove('td-has-starting-point');
  }
}

/**
 * Check if starting point was chosen.
 * @param {Element} canvasEl - Canvas element
 * @returns {boolean}
 */
export function tdStartingPointChosen(canvasEl) {
  return !!canvasEl?._tdStartingPointChosen;
}

/**
 * Layout the roadmap spine.
 * @param {Element} canvasEl - Canvas element
 * @returns {void}
 */
export function tdLayoutSpine(canvasEl) {
  if (!canvasEl) return;
  const spine = canvasEl.querySelector('.td-forms-spine');
  const sections = canvasEl.querySelectorAll('.td-form-section');
  if (!spine || !sections.length) return;

  const first = sections[0];
  const last = sections[sections.length - 1];
  const firstRect = first.getBoundingClientRect();
  const lastRect = last.getBoundingClientRect();
  const canvasRect = canvasEl.getBoundingClientRect();

  spine.style.top = `${firstRect.top - canvasRect.top + firstRect.height / 2}px`;
  spine.style.height = `${lastRect.top - firstRect.top + lastRect.height / 2}px`;
}

/**
 * Find the canvas scroller element.
 * @param {Element} canvasEl - Canvas element
 * @returns {Element|null}
 */
export function tdFindCanvasScroller(canvasEl) {
  if (!canvasEl) return null;
  return canvasEl.querySelector('.td-canvas-forms') || canvasEl;
}

/**
 * Sync sidebar height with canvas.
 * @param {Element} canvasEl - Canvas element
 * @returns {void}
 */
export function tdSyncSidebarHeight(canvasEl) {
  if (!canvasEl) return;
  const side = canvasEl.querySelector('.td-canvas-side');
  const forms = canvasEl.querySelector('.td-canvas-forms');
  if (!side || !forms) return;
  side.style.maxHeight = `${forms.clientHeight}px`;
}

/**
 * Sync scroll cushion.
 * @param {Element} canvasEl - Canvas element
 * @returns {void}
 */
export function tdSyncScrollCushion(canvasEl) {
  if (!canvasEl) return;
  const scroller = tdFindCanvasScroller(canvasEl);
  if (!scroller) return;
  
  const cushion = canvasEl.querySelector('.td-scroll-cushion');
  if (!cushion) return;
  
  const scrollTop = scroller.scrollTop;
  const scrollHeight = scroller.scrollHeight;
  const clientHeight = scroller.clientHeight;
  const atBottom = scrollTop + clientHeight >= scrollHeight - 10;
  
  cushion.style.height = atBottom ? '0' : '80px';
}

/**
 * Get required section for a field.
 * @param {string} field - Field name
 * @returns {string|null} Section ID
 */
export function tdRequiredSectionForField(field) {
  const map = {
    origin: '#td-sec-where',
    destination: '#td-sec-where',
    activity: '#td-sec-what',
    crew: '#td-sec-who',
    startDate: '#td-sec-when',
    durationDays: '#td-sec-when',
    forecastSource: '#td-sec-when',
    distance: '#td-sec-details',
    notes: '#td-sec-details',
  };
  return map[field] || null;
}

/**
 * Check if start date is in the past.
 * @param {Object} state - Form state
 * @returns {boolean}
 */
export function tdWhenStartIsPast(state) {
  if (!state || !state.startDate) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const start = new Date(state.startDate);
  return start < today;
}

/**
 * Get missing required fields.
 * @param {Object} state - Form state
 * @returns {string[]} Missing field names
 */
export function tdMissingRequiredFields(state) {
  if (!state) return REQUIRED_FIELDS;
  return REQUIRED_FIELDS.filter(f => {
    const val = state[f];
    return val === '' || val === null || val === undefined;
  });
}

/**
 * Refresh required attention (highlight missing sections).
 * @param {Element} canvasEl - Canvas element
 * @param {Object} state - Form state
 * @returns {void}
 */
export function tdRefreshRequiredAttention(canvasEl, state) {
  if (!canvasEl || !state) return;
  
  const missing = tdMissingRequiredFields(state);
  
  TD_FORM_SECTION_IDS.forEach(selector => {
    const section = canvasEl.querySelector(selector);
    if (!section) return;
    
    const badge = section.querySelector('.badge');
    const peek = section.querySelector('[data-peek]');
    
    // Check if this section has missing required fields
    const sectionFields = getSectionFields(selector);
    const hasMissing = sectionFields.some(f => missing.includes(f));
    
    if (badge) {
      if (hasMissing) {
        badge.textContent = '✗ Missing';
        badge.classList.add('missing');
        badge.classList.remove('complete');
      } else {
        badge.textContent = '✓ Set';
        badge.classList.add('complete');
        badge.classList.remove('missing');
      }
    }
    
    if (peek) {
      peek.textContent = hasMissing ? '!' : '✓';
      peek.classList.toggle('missing', hasMissing);
    }
  });
}

/**
 * Get fields for a section.
 * @param {string} selector - Section selector
 * @returns {string[]} Field names
 */
function getSectionFields(selector) {
  const map = {
    '#td-sec-where': ['origin', 'destination'],
    '#td-sec-what': ['activity'],
    '#td-sec-who': ['crew'],
    '#td-sec-when': ['startDate', 'durationDays', 'forecastSource'],
    '#td-sec-details': ['distance', 'notes'],
  };
  return map[selector] || [];
}

/**
 * Refresh next step callout.
 * @param {Element} canvasEl - Canvas element
 * @param {Object} state - Form state
 * @returns {void}
 */
export function tdRefreshNextStep(canvasEl, state) {
  if (!canvasEl || !state) return;
  
  const nextStep = canvasEl.querySelector('#td-next-step');
  const nextStepText = canvasEl.querySelector('#td-next-step-text');
  if (!nextStep || !nextStepText) return;
  
  const missing = tdMissingRequiredFields(state);
  if (!missing.length) {
    nextStep.hidden = true;
    return;
  }
  
  const fieldLabels = {
    origin: 'Start point',
    activity: 'Activity',
    crew: 'Crew',
    startDate: 'Start date',
    durationDays: 'Duration',
    forecastSource: 'Forecast source',
  };
  
  const nextField = missing[0];
  nextStepText.textContent = fieldLabels[nextField] || nextField;
  nextStep.hidden = false;
}

/**
 * Get crew peek label.
 * @param {Object} state - Form state
 * @returns {string} Label
 */
export function tdCrewPeekLabel(state) {
  if (!state || !state.crew || state.crew === 'solo') return 'Solo';
  return state.crew;
}

/**
 * Refresh section peeks (summary chips in headers).
 * @param {Element} canvasEl - Canvas element
 * @param {Object} state - Form state
 * @returns {void}
 */
export function tdRefreshSectionPeeks(canvasEl, state) {
  if (!canvasEl || !state) return;
  
  // Where peek
  const wherePeek = canvasEl.querySelector('[data-peek="where"]');
  if (wherePeek) {
    wherePeek.textContent = state.origin ? state.origin : (state.destination ? `→ ${state.destination}` : '—');
  }
  
  // What peek
  const whatPeek = canvasEl.querySelector('[data-peek="what"]');
  if (whatPeek) {
    whatPeek.textContent = state.activity ? state.activity : '—';
  }
  
  // Who peek
  const whoPeek = canvasEl.querySelector('[data-peek="who"]');
  if (whoPeek) {
    whoPeek.textContent = tdCrewPeekLabel(state);
  }
  
  // When peek
  const whenPeek = canvasEl.querySelector('[data-peek="when"]');
  if (whenPeek) {
    whenPeek.textContent = state.startDate ? state.startDate : '—';
  }
  
  // Details peek
  const detailsPeek = canvasEl.querySelector('[data-peek="details"]');
  if (detailsPeek) {
    const parts = [];
    if (state.distance) parts.push(`${state.distance} km`);
    if (state.notes) parts.push('Notes');
    detailsPeek.textContent = parts.length ? parts.join(', ') : '—';
  }
}

/**
 * Wire section header clicks (expand/collapse).
 * @param {Element} canvasEl - Canvas element
 * @returns {void}
 */
export function tdWireSectionHeaders(canvasEl) {
  if (!canvasEl) return;
  
  canvasEl.querySelectorAll('.td-form-section .sec-h').forEach(header => {
    header.addEventListener('click', (e) => {
      if (e.target.closest('button, input, select, textarea')) return;
      const section = header.closest('.td-form-section');
      if (section) tdToggleFormSection(canvasEl, section);
    });
    
    header.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        const section = header.closest('.td-form-section');
        if (section) tdToggleFormSection(canvasEl, section);
      }
    });
  });
}

/**
 * Toggle form section expanded/collapsed.
 * @param {Element} canvasEl - Canvas element
 * @param {Element} section - Section element
 * @returns {void}
 */
export function tdToggleFormSection(canvasEl, section) {
  if (!section) return;
  
  const isExpanded = !section.classList.contains('collapsed');
  section.classList.toggle('collapsed');
  
  const header = section.querySelector('.sec-h');
  if (header) {
    header.setAttribute('aria-expanded', !isExpanded);
  }
  
  // Smooth scroll to section
  if (!isExpanded) {
    const scroller = tdFindCanvasScroller(canvasEl);
    if (scroller) {
      scroller.scrollTo({
        top: section.offsetTop - 20,
        behavior: 'smooth',
      });
    }
  }
  
  // Clear any pending toggle timer
  if (section._tdToggleTimer) {
    clearTimeout(section._tdToggleTimer);
    section._tdToggleTimer = null;
  }
}

/**
 * Wire summary row clicks (scroll to section).
 * @param {Element} canvasEl - Canvas element
 * @returns {void}
 */
export function tdWireSummaryRowClicks(canvasEl) {
  if (!canvasEl) return;
  
  canvasEl.querySelectorAll('.td-insp-summary-row[data-field]').forEach(row => {
    row.addEventListener('click', () => {
      const field = row.dataset.field;
      const sectionSelector = tdRequiredSectionForField(field);
      if (sectionSelector) {
        const section = canvasEl.querySelector(sectionSelector);
        if (section) {
          tdToggleFormSection(canvasEl, section);
        }
      }
    });
  });
}

/**
 * Reveal missing required fields with animation.
 * @param {Element} canvasEl - Canvas element
 * @param {Object} state - Form state
 * @returns {void}
 */
export function tdRevealMissingRequired(canvasEl, state) {
  if (!canvasEl || !state) return;
  
  const missing = tdMissingRequiredFields(state);
  if (!missing.length) return;
  
  const firstMissingField = missing[0];
  const sectionSelector = tdRequiredSectionForField(firstMissingField);
  if (!sectionSelector) return;
  
  const section = canvasEl.querySelector(sectionSelector);
  if (!section) return;
  
  // Expand section if collapsed
  if (section.classList.contains('collapsed')) {
    tdToggleFormSection(canvasEl, section);
  }
  
  // Flash the first missing field
  const fieldEl = canvasEl.querySelector(`[data-field="${firstMissingField}"]`);
  if (fieldEl) {
    fieldEl.classList.add('td-field-missing');
    setTimeout(() => fieldEl.classList.remove('td-field-missing'), 2000);
  }
  
  // Scroll to section
  tdScrollToMissingSection(section);
}

/**
 * Scroll to missing section.
 * @param {Element} section - Section element
 * @returns {void}
 */
export function tdScrollToMissingSection(section) {
  if (!section) return;
  const scroller = section.closest('.td-canvas-forms');
  if (scroller) {
    scroller.scrollTo({
      top: section.offsetTop - 20,
      behavior: 'smooth',
    });
  }
}

/**
 * Get activity chip label.
 * @param {string} activity - Activity ID
 * @returns {string} Label
 */
export function tdActivityChipLabel(activity) {
  const labels = {
    walk: 'Walk',
    hike: 'Hike',
    run: 'Run',
    cycle: 'Cycle',
    custom: 'Custom',
  };
  return labels[activity] || activity;
}

/**
 * Get suggested chip description.
 * @param {string} activity - Activity ID
 * @param {number} durationDays - Duration
 * @param {number} distance - Distance
 * @returns {string} Description
 */
export function tdSuggestedChipDesc(activity, durationDays, distance) {
  const parts = [];
  if (durationDays) parts.push(`${durationDays}d`);
  if (distance) parts.push(`${distance}km`);
  return parts.join(' · ') || '—';
}

/**
 * Tune suggestion duration based on average.
 * @param {number} baseDuration - Base duration
 * @param {number} avgDuration - Average duration
 * @returns {number} Tuned duration
 */
export function tdTuneSuggestionDuration(baseDuration, avgDuration) {
  if (!avgDuration) return baseDuration;
  return Math.round((baseDuration + avgDuration) / 2);
}

/**
 * Round distance to nearest km.
 * @param {number} km - Distance in km
 * @returns {number} Rounded distance
 */
export function tdRoundDistanceKm(km) {
  return Math.round(km * 10) / 10;
}

/**
 * Check if waypoint name is junk.
 * @param {string} name - Waypoint name
 * @returns {boolean}
 */
export function tdIsJunkWaypointName(name) {
  if (!name) return true;
  const junk = ['unnamed', 'unknown', 'point', 'waypoint', 'wp', 'marker'];
  return junk.some(j => name.toLowerCase().includes(j));
}

/**
 * Read saved suggestion routes.
 * @returns {Object[]} Routes
 */
export function tdReadSavedSuggestionRoutes() {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = localStorage.getItem('td_suggestion_routes');
    return raw ? JSON.parse(raw) : [];
  } catch (_) { return []; }
}

/**
 * Read favorite suggestion names.
 * @returns {string[]} Names
 */
export function tdReadFavouriteSuggestionNames() {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = localStorage.getItem('td_favourite_suggestions');
    return raw ? JSON.parse(raw) : [];
  } catch (_) { return []; }
}

/**
 * Clear form to defaults.
 * @param {Element} canvasEl - Canvas element
 * @returns {void}
 */
export function tdClearForm(canvasEl) {
  const state = getState();
  if (!state) return;
  
  // Reset to defaults
  setFields({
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
    tripName: '',
    distance: '',
    notes: '',
  });
  
  // Reset UI
  canvasEl.querySelectorAll('.td-form-section .badge').forEach(badge => {
    badge.textContent = '✗ Missing';
    badge.classList.add('missing');
    badge.classList.remove('complete');
  });
  
  canvasEl.querySelectorAll('[data-peek]').forEach(peek => {
    peek.textContent = '—';
  });
  
  // Clear activity selection
  canvasEl.querySelectorAll('.td-activity-opt').forEach(opt => {
    tdSetActive(opt, false);
  });
  
  // Clear when chips
  canvasEl.querySelectorAll('[data-start-segment], [data-duration-days]').forEach(chip => {
    tdSetActive(chip, false);
  });
}

/**
 * Set field value and update UI.
 * @param {Element} canvasEl - Canvas element
 * @param {string} field - Field name
 * @param {*} value - Value
 * @returns {void}
 */
export function tdSetField(canvasEl, field, value) {
  setField(field, value);
  
  // Update pill text
  const pillText = canvasEl.querySelector(`#td-pill-${field}-text`);
  if (pillText) {
    pillText.textContent = value || getEmptyText(field);
    if (value) pillText.classList.remove('empty');
    else pillText.classList.add('empty');
  }
  
  // Update hidden input
  const hidden = canvasEl.querySelector(`#td-${field}`);
  if (hidden) hidden.value = value || '';
  
  // Mark complete/incomplete
  if (value && value !== '') {
    markFieldComplete(field);
  } else if (REQUIRED_FIELDS.includes(field)) {
    markFieldIncomplete(field);
  }
  
  // Refresh peeks and attention
  const state = getState();
  tdRefreshSectionPeeks(canvasEl, state);
  tdRefreshRequiredAttention(canvasEl, state);
  tdRefreshNextStep(canvasEl, state);
}

/**
 * Get empty text for a field.
 * @param {string} field - Field name
 * @returns {string} Empty text
 */
function getEmptyText(field) {
  const texts = {
    origin: 'Set start point',
    destination: 'Add end point',
    activity: 'Select activity',
    crew: 'Solo',
    startDate: 'Set date',
    durationDays: '1 day',
  };
  return texts[field] || '—';
}

/**
 * Standardized active-state toggle.
 * @param {Element} el - Element
 * @param {boolean} active - Active state
 * @param {string} attr - Attribute
 * @returns {void}
 */
export function tdSetActive(el, active, attr = 'pressed') {
  if (!el) return;
  el.classList.toggle('td-active', !!active);
  el.setAttribute('aria-' + attr, active ? 'true' : 'false');
}