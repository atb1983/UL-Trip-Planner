/**
 * TripDesignerView mount/unmount and shell integration.
 * Extracted from TripDesignerView.mjs to separate mount logic from UI.
 */

import { getState, setState, resetState, subscribe, DESIGNER_DRAFT_KEY } from './state.mjs';
import { TRIPDESIGNER_TEMPLATE, TD_INSPECTOR_TEMPLATE, TD_PRESETS_FLASH_MS, TD_GATE_HINT_DISMISS_MS, TD_PRESETS_ENTRY_FLASH_DELAY_MS, RESET_CONFIRM_WINDOW_MS } from './templates.mjs';
import { tdLayoutSpine, tdSyncSidebarHeight, tdSyncScrollCushion, tdWireSectionHeaders, tdWireSummaryRowClicks, tdClearForm, tdSetField, tdSetActive, tdStartingPointChosen, tdSetStartingPoint, tdRefreshRequiredAttention, tdRefreshNextStep, tdRefreshSectionPeeks, tdRevealMissingRequired, tdRefreshPresetHeader, tdShowPickedPreset } from './form.mjs';
import { tdRestorePresetsBannerState, tdFlashPresetsBanner, tdArmGateHintDismiss, tdFilterPresets, tdWirePresetPopovers, tdApplyPreset } from './presets.mjs';
import { tdRefreshEnvironmentPreview, tdWireEnvRefresh, tdEnvRenderDayStrip, tdEnvRenderBestTimes, tdEnvRenderRisks, tdComputeSunTimes, tdEnvPreviewDate, tdFixPastStart, tdRefreshWhenSummary, tdI18nText } from './weather.mjs';
import { tdTryInitLeafletMap, tdMarkPreviewTappable, tdTryInitCanvasRouteMap } from './map.mjs';
import { tdRefreshInspector, tdInspectorOpen, tdInspectorClose, tdScheduleInspectorRefresh } from './inspector.mjs';
import { tdLoadMostRecentDraft, tdHydrateInspirationDraft, tdHydrateEditDraft, tdLoadCustomActivity, tdApplyCustomActivity } from './draft.mjs';

/** Internal picker API reference. */
let _tdPickerApi = null;

/**
 * Mount Trip Designer view into canvas element.
 * @param {Element} canvasEl - Canvas element
 * @returns {void}
 */
export function globalMountTripDesignerView(canvasEl) {
  if (!canvasEl) return;
  
  // Inject template
  canvasEl.innerHTML = TRIPDESIGNER_TEMPLATE;
  
  // Mount inspector
  if (typeof window !== 'undefined' && window.globalRightInspector) {
    window.globalRightInspector.setContent(TD_INSPECTOR_TEMPLATE);
    tdInspectorOpen();
  }
  
  // Initialize state
  const state = getState();
  
  // Apply i18n
  tdApplyI18n(canvasEl);
  
  // Wire section headers
  tdWireSectionHeaders(canvasEl);
  
  // Wire summary row clicks
  tdWireSummaryRowClicks(canvasEl);
  
  // Wire environment preview
  tdWireEnvRefresh(canvasEl);
  
  // Wire presets
  tdRestorePresetsBannerState(canvasEl);
  tdWirePresetPopovers(canvasEl);
  tdFilterPresets(canvasEl);
  
  // Layout spine
  tdLayoutSpine(canvasEl);
  
  // Setup ResizeObserver for spine
  setupSpineObserver(canvasEl);
  
  // Sync sidebar height
  tdSyncSidebarHeight(canvasEl);
  
  // Sync scroll cushion
  const scroller = canvasEl.querySelector('.td-canvas-forms');
  if (scroller) {
    scroller.addEventListener('scroll', () => tdSyncScrollCushion(canvasEl), { passive: true });
    tdSyncScrollCushion(canvasEl);
  }
  
  // Initialize map preview
  initializeMaps(canvasEl, state);
  
  // Initialize environment preview
  tdRefreshEnvironmentPreview(canvasEl, state);
  tdEnvRenderDayStrip(canvasEl, state);
  tdEnvRenderBestTimes(canvasEl, state, tdComputeSunTimes(state.startDate, state));
  tdEnvRenderRisks(canvasEl, state);
  
  // Refresh required attention
  tdRefreshRequiredAttention(canvasEl, state);
  tdRefreshNextStep(canvasEl, state);
  tdRefreshSectionPeeks(canvasEl, state);
  
  // Flash presets banner on fresh mount
  if (!tdStartingPointChosen(canvasEl)) {
    setTimeout(() => {
      tdFlashPresetsBanner(canvasEl, { scroll: false });
      tdArmGateHintDismiss(canvasEl);
    }, TD_PRESETS_ENTRY_FLASH_DELAY_MS);
  }
  
  // Wire sticky deploy bar
  wireStickyDeploy(canvasEl);
  
  // Wire reset button
  wireResetButton(canvasEl);
  
  // Wire back button
  wireBackButton(canvasEl);
  
  // Wire preset buttons
  wirePresetButtons(canvasEl);
  
  // Wire activity options
  wireActivityOptions(canvasEl);
  
  // Wire when chips
  wireWhenChips(canvasEl);
  
  // Wire range picker
  wireRangePicker(canvasEl);
  
  // Wire distance picker
  wireDistancePicker(canvasEl);
  
  // Wire details inputs
  wireDetails(canvasEl);
  
  // Wire route picker
  wireRoutePicker(canvasEl);
  
  // Wire location pills
  wireLocationPills(canvasEl);
  
  // Wire custom pack panel
  wireCustomPackPanel(canvasEl);
  
  // Subscribe to state changes
  const unsubscribe = subscribe((newState, oldState) => {
    onStateChange(canvasEl, newState, oldState);
  });
  canvasEl._tdStateUnsub = unsubscribe;
  
  // Store reference to picker API for cleanup
  canvasEl._tdPickerApi = _tdPickerApi;
  
  // Focus first empty required field
  focusFirstEmptyField(canvasEl);
}

/**
 * Apply i18n to canvas.
 * @param {Element} canvasEl - Canvas element
 * @returns {void}
 */
export function tdApplyI18n(canvasEl) {
  if (!canvasEl) return;
  canvasEl.querySelectorAll('[data-i18n]').forEach(el => {
    const key = el.getAttribute('data-i18n');
    const text = tdI18nText(key);
    if (text !== key) el.textContent = text;
  });
  canvasEl.querySelectorAll('[data-i18n-placeholder]').forEach(el => {
    const key = el.getAttribute('data-i18n-placeholder');
    const text = tdI18nText(key);
    if (text !== key) el.placeholder = text;
  });
  canvasEl.querySelectorAll('[data-i18n-aria-label]').forEach(el => {
    const key = el.getAttribute('data-i18n-aria-label');
    const text = tdI18nText(key);
    if (text !== key) el.setAttribute('aria-label', text);
  });
  canvasEl.querySelectorAll('[data-i18n-title]').forEach(el => {
    const key = el.getAttribute('data-i18n-title');
    const text = tdI18nText(key);
    if (text !== key) el.title = text;
  });
}

/**
 * Setup spine ResizeObserver.
 * @param {Element} canvasEl - Canvas element
 * @returns {void}
 */
function setupSpineObserver(canvasEl) {
  if (canvasEl._tdSpineObserver) return;
  
  const spine = canvasEl.querySelector('.td-forms-spine');
  const sections = canvasEl.querySelectorAll('.td-form-section');
  if (!spine || !sections.length) return;
  
  canvasEl._tdSpineObserver = new ResizeObserver(() => {
    tdLayoutSpine(canvasEl);
  });
  
  sections.forEach(section => canvasEl._tdSpineObserver.observe(section));
}

/**
 * Initialize maps.
 * @param {Element} canvasEl - Canvas element
 * @param {Object} state - Form state
 * @returns {void}
 */
function initializeMaps(canvasEl, state) {
  // Inspector map
  tdTryInitLeafletMap(canvasEl, state);
  
  // Canvas route map (if route applied)
  if (state.route) {
    tdTryInitCanvasRouteMap(canvasEl, state.route);
  }
}

/**
 * Wire sticky deploy bar.
 * @param {Element} canvasEl - Canvas element
 * @returns {void}
 */
function wireStickyDeploy(canvasEl) {
  const deployBtn = canvasEl.querySelector('#td-btn-deploy-sticky');
  if (!deployBtn) return;
  
  deployBtn.addEventListener('click', async () => {
    const state = getState();
    if (!areRequiredFieldsComplete(state)) {
      tdRevealMissingRequired(canvasEl, state);
      return;
    }
    
    // Create trip
    await createTrip(canvasEl, state);
  });
  
  // Pin button
  const pinBtn = canvasEl.querySelector('#td-sticky-pin');
  if (pinBtn) {
    pinBtn.addEventListener('click', () => {
      const pinned = pinBtn.getAttribute('aria-pressed') === 'true';
      pinBtn.setAttribute('aria-pressed', !pinned);
      canvasEl.querySelector('.td-sticky-deploy').classList.toggle('unpinned', !pinned);
    });
  }
}

/**
 * Create trip from state.
 * @param {Element} canvasEl - Canvas element
 * @param {Object} state - Form state
 * @returns {Promise<void>}
 */
async function createTrip(canvasEl, state) {
  // This would call the trip creation API
  // For now, show success toast
  if (typeof window !== 'undefined' && window.globalShowToast) {
    window.globalShowToast('Trip created! Starting prep...');
  }
  
  // Switch to deployed mode
  if (typeof window !== 'undefined' && window.globalShellMode) {
    window.globalShellMode.set('deployed');
  }
}

/**
 * Wire reset button.
 * @param {Element} canvasEl - Canvas element
 * @returns {void}
 */
function wireResetButton(canvasEl) {
  const resetBtn = canvasEl.querySelector('#td-btn-reset');
  if (!resetBtn) return;
  
  resetBtn.addEventListener('click', () => handleResetClick(canvasEl, resetBtn));
}

/**
 * Handle reset click (two-step confirmation).
 * @param {Element} canvasEl - Canvas element
 * @param {Element} btn - Reset button
 * @returns {void}
 */
export function handleResetClick(canvasEl, btn) {
  if (!btn) return;
  
  const now = Date.now();
  const lastReset = btn._tdLastReset || 0;
  
  if (now - lastReset < RESET_CONFIRM_WINDOW_MS) {
    // Second click - confirm reset
    resetDraft(canvasEl);
    btn._tdLastReset = 0;
    btn.textContent = '↺ Reset';
    btn.classList.remove('td-reset-confirm');
    return;
  }
  
  // First click - show confirmation
  btn._tdLastReset = now;
  btn.textContent = '↺ Confirm Reset?';
  btn.classList.add('td-reset-confirm');
  
  // Auto-cancel after window
  setTimeout(() => {
    if (btn._tdLastReset === now) {
      btn._tdLastReset = 0;
      btn.textContent = '↺ Reset';
      btn.classList.remove('td-reset-confirm');
    }
  }, RESET_CONFIRM_WINDOW_MS);
}

/**
 * Reset draft.
 * @param {Element} canvasEl - Canvas element
 * @returns {void}
 */
export function resetDraft(canvasEl) {
  resetState();
  tdClearForm(canvasEl);
  tdSetStartingPoint(canvasEl, false);
  
  // Reset presets banner
  tdSetPresetsBanner(canvasEl, false);
  tdShowPickedPreset(canvasEl, null);
  
  // Flash presets banner
  tdFlashPresetsBanner(canvasEl, { scroll: false });
  tdArmGateHintDismiss(canvasEl);
  
  // Refresh everything
  const state = getState();
  tdRefreshRequiredAttention(canvasEl, state);
  tdRefreshNextStep(canvasEl, state);
  tdRefreshSectionPeeks(canvasEl, state);
  tdRefreshEnvironmentPreview(canvasEl, state);
  
  // Show toast
  if (typeof window !== 'undefined' && window.globalShowToast) {
    window.globalShowToast('Form reset');
  }
}

/**
 * Wire back button.
 * @param {Element} canvasEl - Canvas element
 * @returns {void}
 */
function wireBackButton(canvasEl) {
  const backBtn = canvasEl.querySelector('#td-btn-back');
  if (!backBtn) return;
  
  backBtn.addEventListener('click', () => {
    if (typeof window !== 'undefined' && window.globalShellMode) {
      window.globalShellMode.set('dashboard');
    }
  });
}

/**
 * Wire preset buttons.
 * @param {Element} canvasEl - Canvas element
 * @returns {void}
 */
function wirePresetButtons(canvasEl) {
  canvasEl.querySelectorAll('.td-preset[data-preset]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const presetId = btn.dataset.preset;
      await tdApplyPreset(presetId);
      
      // Update UI
      canvasEl.querySelectorAll('.td-preset[data-preset]').forEach(b => tdSetActive(b, false));
      tdSetActive(btn, true);
      tdShowPickedPreset(canvasEl, btn.querySelector('.pn')?.textContent || '');
      tdSetStartingPoint(canvasEl, true);
      tdSetPresetsBanner(canvasEl, true);
      
      // Refresh
      const state = getState();
      tdRefreshRequiredAttention(canvasEl, state);
      tdRefreshNextStep(canvasEl, state);
      tdRefreshSectionPeeks(canvasEl, state);
    });
  });
}

/**
 * Wire activity options.
 * @param {Element} canvasEl - Canvas element
 * @returns {void}
 */
function wireActivityOptions(canvasEl) {
  canvasEl.querySelectorAll('.td-activity-opt').forEach(opt => {
    opt.addEventListener('click', () => {
      canvasEl.querySelectorAll('.td-activity-opt').forEach(o => tdSetActive(o, false));
      tdSetActive(opt, true);
      
      const activity = opt.dataset.activity;
      const intensity = opt.dataset.intensity;
      
      if (activity === 'custom') {
        // Open custom pack panel
        tdOpenCustomPackPanel(canvasEl);
      } else {
        tdSetField(canvasEl, 'activity', activity);
        if (intensity) tdSetField(canvasEl, 'intensity', intensity);
      }
    });
  });
}

/**
 * Wire when chips.
 * @param {Element} canvasEl - Canvas element
 * @returns {void}
 */
function wireWhenChips(canvasEl) {
  // Start segment chips
  canvasEl.querySelectorAll('[data-start-segment]').forEach(chip => {
    chip.addEventListener('click', () => {
      canvasEl.querySelectorAll('[data-start-segment]').forEach(c => tdSetActive(c, false));
      tdSetActive(chip, true);
      
      const segment = chip.dataset.startSegment;
      const today = new Date();
      let date;
      
      switch (segment) {
        case 'now':
        case 'today':
          date = today;
          break;
        case 'tomorrow':
          date = new Date(today);
          date.setDate(date.getDate() + 1);
          break;
        case '+2':
          date = new Date(today);
          date.setDate(date.getDate() + 2);
          break;
        case 'recommended':
          // Would calculate recommended date
          date = today;
          break;
      }
      
      if (date) {
        tdSetField(canvasEl, 'startDate', date.toISOString().split('T')[0]);
        tdSetField(canvasEl, 'startSource', segment === 'recommended' ? 'recommended' : 'quick');
      }
    });
  });
  
  // Duration chips
  canvasEl.querySelectorAll('[data-duration-days]').forEach(chip => {
    chip.addEventListener('click', () => {
      canvasEl.querySelectorAll('[data-duration-days]').forEach(c => tdSetActive(c, false));
      tdSetActive(chip, true);
      
      const days = chip.dataset.durationDays;
      if (days === 'recommended') {
        // Would calculate recommended duration
        tdSetField(canvasEl, 'durationDays', 2);
        tdSetField(canvasEl, 'durationSource', 'recommended');
      } else {
        tdSetField(canvasEl, 'durationDays', parseFloat(days));
        tdSetField(canvasEl, 'durationSource', 'quick');
      }
    });
  });
  
  // Range pill (custom start/end)
  const rangePill = canvasEl.querySelector('#td-range-pill');
  const inlinePicker = canvasEl.querySelector('#td-inline-range-picker');
  if (rangePill && inlinePicker) {
    rangePill.addEventListener('click', () => {
      const expanded = rangePill.getAttribute('aria-expanded') === 'true';
      rangePill.setAttribute('aria-expanded', !expanded);
      inlinePicker.hidden = expanded;
      if (!expanded) {
        // Initialize TripRangePicker
        initializeRangePicker(canvasEl);
      }
    });
  }
}

/**
 * Initialize TripRangePicker.
 * @param {Element} canvasEl - Canvas element
 * @returns {void}
 */
function initializeRangePicker(canvasEl) {
  const host = canvasEl.querySelector('#td-inline-range-host');
  if (!host || host._tdRangePicker) return;
  
  if (typeof window !== 'undefined' && window.TripRangePicker && window.TripRangePicker.mount) {
    window.TripRangePicker.mount(host, {
      onChange: (start, end) => {
        tdSetField(canvasEl, 'startDate', start);
        tdSetField(canvasEl, 'durationDays', Math.ceil((new Date(end) - new Date(start)) / 86400000) + 1);
        tdSetField(canvasEl, 'startSource', 'custom');
        tdSetField(canvasEl, 'durationSource', 'custom');
      },
    });
    host._tdRangePicker = true;
  }
}

/**
 * Wire distance picker.
 * @param {Element} canvasEl - Canvas element
 * @returns {void}
 */
function wireDistancePicker(canvasEl) {
  const pill = canvasEl.querySelector('#td-distance-pill');
  const inlinePicker = canvasEl.querySelector('#td-inline-distance-picker');
  if (!pill || !inlinePicker) return;
  
  pill.addEventListener('click', () => {
    const expanded = pill.getAttribute('aria-expanded') === 'true';
    pill.setAttribute('aria-expanded', !expanded);
    inlinePicker.hidden = expanded;
    if (!expanded) {
      initializeDistancePicker(canvasEl);
    }
  });
}

/**
 * Initialize TripDistancePicker.
 * @param {Element} canvasEl - Canvas element
 * @returns {void}
 */
function initializeDistancePicker(canvasEl) {
  const host = canvasEl.querySelector('#td-inline-distance-host');
  if (!host || host._tdDistancePicker) return;
  
  if (typeof window !== 'undefined' && window.TripDistancePicker && window.TripDistancePicker.mount) {
    window.TripDistancePicker.mount(host, {
      onChange: (distance) => {
        tdSetField(canvasEl, 'distance', distance);
      },
    });
    host._tdDistancePicker = true;
  }
}

/**
 * Wire details inputs.
 * @param {Element} canvasEl - Canvas element
 * @returns {void}
 */
function wireDetails(canvasEl) {
  const nameInput = canvasEl.querySelector('#td-trip-name');
  if (nameInput) {
    nameInput.addEventListener('input', () => tdSetField(canvasEl, 'tripName', nameInput.value));
  }
  
  const notesInput = canvasEl.querySelector('#td-notes');
  if (notesInput) {
    notesInput.addEventListener('input', () => tdSetField(canvasEl, 'notes', notesInput.value));
  }
}

/**
 * Wire route picker.
 * @param {Element} canvasEl - Canvas element
 * @returns {void}
 */
function wireRoutePicker(canvasEl) {
  const routeOpen = canvasEl.querySelector('#td-route-open');
  const routePicker = canvasEl.querySelector('#td-route-picker');
  const routeBack = canvasEl.querySelector('#td-route-picker-back');
  const routeCreate = canvasEl.querySelector('#td-route-create');
  const routeUse = canvasEl.querySelector('#td-route-use');
  
  if (routeOpen && routePicker) {
    routeOpen.addEventListener('click', () => {
      routePicker.hidden = false;
      routePicker.classList.remove('td-route-picker-card');
      loadRoutesIntoPicker(canvasEl);
    });
  }
  
  if (routeBack && routePicker) {
    routeBack.addEventListener('click', () => {
      routePicker.hidden = true;
    });
  }
  
  if (routeCreate) {
    routeCreate.addEventListener('click', () => {
      // Open MapPanel for new route
      if (typeof window !== 'undefined' && window.MapPanel && window.MapPanel.open) {
        window.MapPanel.open({ mode: 'newRoute' });
      }
      routePicker.hidden = true;
    });
  }
  
  if (routeUse) {
    routeUse.addEventListener('click', () => {
      // Apply selected route
      applySelectedRoute(canvasEl);
      routePicker.hidden = true;
    });
  }
}

/**
 * Load routes into picker.
 * @param {Element} canvasEl - Canvas element
 * @returns {void}
 */
function loadRoutesIntoPicker(canvasEl) {
  const list = canvasEl.querySelector('#td-route-list');
  const empty = canvasEl.querySelector('#td-route-picker-empty');
  const useBtn = canvasEl.querySelector('#td-route-use');
  if (!list) return;
  
  // Get routes from SavedRoutesPanel
  const routes = (typeof window !== 'undefined' && window.SavedRoutesPanel && window.SavedRoutesPanel.getRoutes)
    ? window.SavedRoutesPanel.getRoutes()
    : [];
  
  if (!routes.length) {
    if (list) list.innerHTML = '';
    if (empty) empty.hidden = false;
    if (useBtn) useBtn.disabled = true;
    return;
  }
  
  if (empty) empty.hidden = true;
  
  list.innerHTML = routes.map((route, i) => `
    <div class="td-route-item" role="option" data-route-index="${i}" tabindex="0">
      <div class="td-route-item-main">
        <span class="td-route-item-name">${route.name}</span>
        <span class="td-route-item-meta">${formatRouteMeta(route)}</span>
      </div>
      <button type="button" class="td-route-item-edit" data-i18n-aria-label="designer.routePicker.edit" aria-label="Edit route">✎</button>
    </div>
  `).join('');
  
  // Wire route selection
  list.querySelectorAll('.td-route-item').forEach((item, i) => {
    item.addEventListener('click', (e) => {
      if (e.target.closest('.td-route-item-edit')) return;
      list.querySelectorAll('.td-route-item').forEach(it => it.classList.remove('selected'));
      item.classList.add('selected');
      if (useBtn) useBtn.disabled = false;
      list._tdSelectedRoute = routes[i];
    });
    
    item.querySelector('.td-route-item-edit')?.addEventListener('click', (e) => {
      e.stopPropagation();
      // Open route in MapPanel
      if (typeof window !== 'undefined' && window.MapPanel && window.MapPanel.open) {
        window.MapPanel.open({ mode: 'edit', route: routes[i] });
      }
    });
  });
}

/**
 * Format route meta.
 * @param {Object} route - Route
 * @returns {string} Meta string
 */
function formatRouteMeta(route) {
  const parts = [];
  if (route.distance) parts.push(`${route.distance} km`);
  if (route.duration) parts.push(route.duration);
  if (route.ascent) parts.push(`${route.ascent}m ↑`);
  return parts.join(' · ');
}

/**
 * Apply selected route.
 * @param {Element} canvasEl - Canvas element
 * @returns {void}
 */
function applySelectedRoute(canvasEl) {
  const list = canvasEl.querySelector('#td-route-list');
  if (!list || !list._tdSelectedRoute) return;
  
  const route = list._tdSelectedRoute;
  const waypoints = route.waypoints || [];
  
  if (waypoints.length >= 1) {
    tdSetField(canvasEl, 'origin', waypoints[0].name || `${waypoints[0].lat}, ${waypoints[0].lon}`);
  }
  if (waypoints.length >= 2) {
    tdSetField(canvasEl, 'destination', waypoints[waypoints.length - 1].name || `${waypoints[waypoints.length - 1].lat}, ${waypoints[waypoints.length - 1].lon}`);
  }
  if (waypoints.length > 2) {
    // Add stops
    waypoints.slice(1, -1).forEach((wp, i) => {
      // Would add stop pills dynamically
    });
  }
  
  // Store route reference in state
  const state = getState();
  state.route = route;
  setState(state);
  
  // Update UI
  updateRouteBar(canvasEl, route);
  
  // Initialize canvas route map
  tdTryInitCanvasRouteMap(canvasEl, route);
}

/**
 * Update route bar UI.
 * @param {Element} canvasEl - Canvas element
 * @param {Object} route - Route
 * @returns {void}
 */
function updateRouteBar(canvasEl, route) {
  const bar = canvasEl.querySelector('#td-route-bar');
  const chain = canvasEl.querySelector('#td-route-chain');
  const applied = canvasEl.querySelector('#td-route-applied');
  const name = canvasEl.querySelector('#td-route-name');
  const meta = canvasEl.querySelector('#td-route-meta');
  const detailAct = canvasEl.querySelector('#td-route-detail-act');
  const detailStops = canvasEl.querySelector('#td-route-detail-stops');
  const detailAscent = canvasEl.querySelector('#td-route-detail-ascent');
  
  if (!bar || !chain || !applied) return;
  
  chain.hidden = true;
  applied.hidden = false;
  
  if (name) name.textContent = route.name;
  if (meta) meta.textContent = formatRouteMeta(route);
  if (detailAct) detailAct.textContent = route.activity || '';
  if (detailStops) detailStops.textContent = route.waypoints ? `${route.waypoints.length - 2} stops` : '';
  if (detailAscent) detailAscent.textContent = route.ascent ? `${route.ascent}m ↑` : '';
}

/**
 * Wire location pills.
 * @param {Element} canvasEl - Canvas element
 * @returns {void}
 */
function wireLocationPills(canvasEl) {
  // Origin pill
  const originPill = canvasEl.querySelector('#td-pill-origin');
  const originEdit = canvasEl.querySelector('#td-pill-origin-edit');
  if (originPill) {
    originPill.addEventListener('click', () => tdRequestLocation(canvasEl, 'origin'));
  }
  if (originEdit) {
    originEdit.addEventListener('click', (e) => {
      e.stopPropagation();
      tdRequestLocation(canvasEl, 'origin');
    });
  }
  
  // Destination pill
  const destPill = canvasEl.querySelector('#td-pill-dest');
  const destEdit = canvasEl.querySelector('#td-pill-dest-edit');
  if (destPill) {
    destPill.addEventListener('click', () => tdRequestLocation(canvasEl, 'destination'));
  }
  if (destEdit) {
    destEdit.addEventListener('click', (e) => {
      e.stopPropagation();
      tdRequestLocation(canvasEl, 'destination');
    });
  }
  
  // Add stop button
  const addStop = canvasEl.querySelector('#td-add-stop');
  if (addStop) {
    addStop.addEventListener('click', () => tdRequestLocation(canvasEl, 'stops'));
  }
}

/**
 * Request location (open picker).
 * @param {Element} canvasEl - Canvas element
 * @param {string} field - Field name
 * @returns {void}
 */
export function tdRequestLocation(canvasEl, field) {
  if (!canvasEl) return;
  
  const panel = canvasEl.querySelector('#td-picker-panel');
  if (!panel) return;
  
  // Set target field
  panel.dataset.targetField = field;
  
  // Initialize SetLocationPicker
  if (typeof window !== 'undefined' && window.globalGetSetLocationPickerHtml) {
    panel.innerHTML = window.globalGetSetLocationPickerHtml();
    if (window.globalInitSetLocationPicker) {
      window.globalInitSetLocationPicker({
        onApply: (location) => {
          tdSetField(canvasEl, field, location.name || `${location.lat}, ${location.lon}`);
          panel.hidden = true;
        },
        onCancel: () => {
          panel.hidden = true;
        },
      });
    }
  }
  
  panel.hidden = false;
}

/**
 * Open custom pack panel.
 * @param {Element} canvasEl - Canvas element
 * @returns {void}
 */
export function tdOpenCustomPackPanel(canvasEl) {
  if (!canvasEl) return;
  
  const panel = canvasEl.querySelector('#td-custom-pack-panel');
  if (!panel) return;
  
  // Load existing custom activity
  const custom = tdLoadCustomActivity();
  if (custom) {
    panel.querySelector('#td-custom-name-input').value = custom.name || '';
    panel.querySelectorAll('.td-int-opt').forEach(opt => {
      tdSetActive(opt, opt.dataset.intensity === (custom.intensity || 'mod'));
    });
  }
  
  panel.hidden = false;
  
  // Wire save/cancel
  const saveBtn = panel.querySelector('#td-custom-pack-save');
  const cancelBtn = panel.querySelector('#td-custom-pack-cancel');
  
  const handleSave = () => {
    const name = panel.querySelector('#td-custom-name-input').value.trim();
    const intensity = panel.querySelector('.td-int-opt.td-active')?.dataset.intensity || 'mod';
    
    if (!name) return;
    
    tdApplyCustomActivity(name, intensity);
    panel.hidden = true;
    
    // Update activity grid
    const customOpt = canvasEl.querySelector('.td-activity-opt-custom');
    if (customOpt) {
      customOpt.querySelector('#td-custom-activity-label').textContent = name;
      customOpt.querySelector('#td-custom-activity-al').textContent = intensity;
      customOpt.querySelector('#td-custom-activity-al').hidden = false;
      tdSetActive(customOpt, true);
      tdSetField(canvasEl, 'activity', 'custom');
      tdSetField(canvasEl, 'intensity', intensity);
    }
  };
  
  saveBtn.onclick = handleSave;
  cancelBtn.onclick = () => { panel.hidden = true; };
}

/**
 * Unmount Trip Designer view.
 * @param {Element} canvasEl - Canvas element
 * @returns {void}
 */
export function globalUnmountTripDesignerView(canvasEl) {
  if (!canvasEl) return;
  
  // Release location picker
  if (_tdPickerApi && typeof _tdPickerApi.destroy === 'function') {
    try { _tdPickerApi.destroy(); } catch (_) {}
    _tdPickerApi = null;
  }
  
  // Unsubscribe state
  if (canvasEl._tdStateUnsub) {
    try { canvasEl._tdStateUnsub(); } catch (_) {}
    canvasEl._tdStateUnsub = null;
  }
  
  // Release spine observer
  if (canvasEl._tdSpineObserver) {
    try { canvasEl._tdSpineObserver.disconnect(); } catch (_) {}
    canvasEl._tdSpineObserver = null;
  }
  
  // Clear timers
  clearTimers(canvasEl);
  
  // Release plugin hooks
  releasePluginHooks(canvasEl);
  
  // Release popover listeners
  tdUnwireRangePicker(canvasEl);
  
  // Clear canvas
  canvasEl.innerHTML = '';
  
  // Destroy Leaflet maps
  destroyMaps(canvasEl);
  
  // Close inspector
  tdInspectorClose();
  
  // Restore sidebar
  const shellRail = document.getElementById('shell-rail');
  if (shellRail) shellRail.style.display = '';
  
  // Reset state
  try { resetState(); } catch (_) {}
}

/**
 * Clear all timers.
 * @param {Element} canvasEl - Canvas element
 * @returns {void}
 */
function clearTimers(canvasEl) {
  if (canvasEl._tdEntryFlashTimer) {
    try { clearTimeout(canvasEl._tdEntryFlashTimer); } catch (_) {}
    canvasEl._tdEntryFlashTimer = null;
  }
  if (canvasEl._tdGateHintTimer) {
    try { clearTimeout(canvasEl._tdGateHintTimer); } catch (_) {}
    canvasEl._tdGateHintTimer = null;
  }
  if (canvasEl._tdPresetsFlashTimer) {
    try { clearTimeout(canvasEl._tdPresetsFlashTimer); } catch (_) {}
    canvasEl._tdPresetsFlashTimer = null;
  }
  if (_tdInspectorTimer) {
    clearTimeout(_tdInspectorTimer);
    _tdInspectorTimer = null;
  }
  if (_tdForecastStableTimer) {
    clearTimeout(_tdForecastStableTimer);
    _tdForecastStableTimer = null;
  }
  
  // Section toggle timers
  canvasEl.querySelectorAll('.td-form-section').forEach(section => {
    if (section._tdToggleTimer) {
      try { clearTimeout(section._tdToggleTimer); } catch (_) {}
      section._tdToggleTimer = null;
    }
  });
}

/**
 * Release plugin hooks.
 * @param {Element} canvasEl - Canvas element
 * @returns {void}
 */
function releasePluginHooks(canvasEl) {
  if (canvasEl._tdPluginStorageListener && typeof window !== 'undefined') {
    try { window.removeEventListener('storage', canvasEl._tdPluginStorageListener); } catch (_) {}
    canvasEl._tdPluginStorageListener = null;
  }
  if (canvasEl._tdApplyPluginsWrap && typeof window !== 'undefined') {
    try {
      if (window.globalApplyPlugins === canvasEl._tdApplyPluginsWrap.wrapped) {
        window.globalApplyPlugins = canvasEl._tdApplyPluginsWrap.original;
      }
    } catch (_) {}
    canvasEl._tdApplyPluginsWrap = null;
  }
}

/**
 * Unwire range picker.
 * @param {Element} canvasEl - Canvas element
 * @returns {void}
 */
function tdUnwireRangePicker(canvasEl) {
  // Clean up document listeners for popover dismissal
  // Would remove any document click listeners added for popovers
}

/**
 * Destroy Leaflet maps.
 * @param {Element} canvasEl - Canvas element
 * @returns {void}
 */
function destroyMaps(canvasEl) {
  try {
    const mapContainers = canvasEl.querySelectorAll(".td-insp-map");
    for (const mc of mapContainers) {
      if (mc._leafletMap) {
        mc._leafletMap.remove();
        mc._leafletMap = null;
        mc._leafletMarker = null;
      }
    }
    
    const routeHost = canvasEl.querySelector('#td-canvas-leaflet-host');
    if (routeHost && routeHost._tdLeafletMap) {
      routeHost._tdLeafletMap.remove();
      routeHost._tdLeafletMap = null;
      routeHost._tdLeafletPolyline = null;
      routeHost._tdLeafletMarkers = null;
    }
  } catch (_) {}
}

/**
 * Focus first empty required field.
 * @param {Element} canvasEl - Canvas element
 * @returns {void}
 */
function focusFirstEmptyField(canvasEl) {
  if (!canvasEl) return;
  const state = getState();
  const missing = tdMissingRequiredFields(state);
  if (!missing.length) return;
  
  const firstMissing = missing[0];
  const fieldEl = canvasEl.querySelector(`[data-field="${firstMissing}"]`);
  if (fieldEl) {
    fieldEl.focus({ preventScroll: true });
  }
}

// Re-export draft functions
export { tdLoadMostRecentDraft, tdHydrateInspirationDraft, tdHydrateEditDraft, tdLoadCustomActivity, tdApplyCustomActivity } from './draft.mjs';