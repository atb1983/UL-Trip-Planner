/* ai-modal.mjs — TripDesigner helpers (split from misc.mjs).
 * Functions attach to globalThis; shared state lives in ./state.mjs.
 */
import { activityGrade } from '/js/services/EffortGrade.mjs';


globalThis._tdPopEsc = function _tdPopEsc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
};;

globalThis._tdMemberId = function _tdMemberId(m) {
  // Normalize the member id across shapes: CrewPanel members carry
  // memberId (exp-*/prt-*), legacy designer entries carried id. Name is the
  // last-resort key (self entry: '__self__' → name).
  return m.memberId || m.id || m.name;
};;

globalThis._tdEsc = function _tdEsc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
};;

globalThis._tdSafeBg = function _tdSafeBg(bg) {
  if (typeof bg !== 'string') return '';
  var trimmed = bg.trim();
  if (!trimmed) return '';
  if (trimmed.indexOf('linear-gradient(') !== 0 && trimmed.indexOf('radial-gradient(') !== 0) return '';
  if (/["'\\<]/.test(trimmed)) return '';
  return trimmed;
};;

globalThis.tdSetupAiModal = function tdSetupAiModal(canvasEl) {
  // ── Build the modal body HTML (2×2 mood grid + Generate CTA) ──
  // Localized through tdI18nText (the designer's own resolver, same as the
  // modal title above) and built PER OPEN, so the current locale applies even
  // when the user switched language after the panel mounted. Every string
  // keeps its English literal as the fallback, so a missing dict key renders
  // today's copy instead of a raw key.
  function buildBodyHtml() {
    var tt = function (key, fallback) {
      return (typeof globalThis.tdI18nText === 'function') ? globalThis.tdI18nText(key, fallback) : fallback;
    };
    return '' +
'<div class="ai-smc-body">' +
  '<div class="ai-smc-body-desc">' + tt('designer.ai.desc', 'Pick a mood and we will set up a trip suited to it.') + '</div>' +
  '<div class="ai-smc-opt-grid">' +
    '<button type="button" class="ai-smc-option" data-preset="weekend-relax" aria-pressed="false">' +
      '<span class="ai-smc-option-emoji" aria-hidden="true">' + ((window.UL_ICONS || {}).svgBeach || '') + '</span>' + tt('designer.ai.opt.weekendRelax', 'A relaxing weekend') +
    '</button>' +
    '<button type="button" class="ai-smc-option" data-preset="peak-challenge" aria-pressed="false">' +
      '<span class="ai-smc-option-emoji" aria-hidden="true">' + ((window.UL_ICONS || {}).svgMountain || '') + '</span>' + tt('designer.ai.opt.peakChallenge', 'A challenging peak') +
    '</button>' +
    '<button type="button" class="ai-smc-option" data-preset="scenic-views" aria-pressed="false">' +
      '<span class="ai-smc-option-emoji" aria-hidden="true">🌄</span>' + tt('designer.ai.opt.scenicViews', 'Something with great views') +
    '</button>' +
    '<button type="button" class="ai-smc-option" data-preset="multi-day" aria-pressed="false">' +
      '<span class="ai-smc-option-emoji" aria-hidden="true">🥾</span>' + tt('designer.ai.opt.multiDay', 'A multi-day trek') +
    '</button>' +
  '</div>' +
  '<button type="button" class="ai-smc-generate" disabled aria-disabled="true">' +
    tt('designer.ai.generate', 'Generate Trip') +
  '</button>' +
'</div>';
  }

  var overlay = null;
  var selectedPreset = null;

  function openSurpriseModal() {
    if (typeof window.globalShowSharedModal !== 'function') return;
    overlay = window.globalShowSharedModal({
      id: 'smc-surprise-me',
      icon: '🪄',
      title: tdResolveBadgeText('designer.ai.title', 'What kind of trip are you in the mood for?'),
      bodyHtml: buildBodyHtml()
    });
    if (!overlay) return;

    // Wire option clicks
    var opts = overlay.querySelectorAll('.ai-smc-option');
    var genBtn = overlay.querySelector('.ai-smc-generate');
    opts.forEach(function (opt) {
      opt.addEventListener('click', function () {
        // Single-select mood grid: the state is carried by aria-pressed as
        // well as the .selected tint, so the choice is not colour-only.
        opts.forEach(function (o) {
          o.classList.remove('selected');
          o.setAttribute('aria-pressed', 'false');
        });
        opt.classList.add('selected');
        opt.setAttribute('aria-pressed', 'true');
        selectedPreset = opt.getAttribute('data-preset');
        if (genBtn) { genBtn.disabled = false; genBtn.setAttribute('aria-disabled', 'false'); genBtn.style.opacity = '1'; }
      });
    });

    // Wire generate button
    if (genBtn) {
      genBtn.addEventListener('click', function () {
        if (!selectedPreset) return;
        // Fetch the canvas fresh on each click (not from closure) so
        // re-mounts don't operate on a stale DOM reference.
        var el = (typeof document !== 'undefined') ? document.getElementById('tripdesigner-view') : null;
        if (!el) return;
        var history = tdReadTripHistory();
        // Smarter origin: use the canonical home-location name (set by
        // dashboard geolocation flow) via tdGetAvailableUserLocation.
        // Falls back to legacy keys if unavailable.
        var homeOrigin = '';
        try {
          var userLoc = tdGetAvailableUserLocation();
          homeOrigin = (typeof localStorage !== 'undefined' && localStorage.getItem('user_location_name'))
            || (userLoc && (userLoc.locationName || userLoc.name))
            || (typeof localStorage !== 'undefined' && localStorage.getItem('ul_user_location_name'))
            || (typeof window !== 'undefined' && window.__userLastLocationName);
        } catch (_) {}
        var smartOrigins = {
          'weekend-relax': homeOrigin || 'Yosemite Valley',
          'peak-challenge': homeOrigin || 'Mt Whitney',
          'scenic-views': homeOrigin || 'Lake Tahoe',
          'multi-day': homeOrigin || 'PCT Section J'
        };
        var presetData = {
      // No demo crew names (same rule as the suggested presets above):
      // Surprise Me fills structure, crew stays 'solo' until chosen.
      'weekend-relax': { origin: smartOrigins['weekend-relax'], dest: 'Trailhead Vista', activity: 'walk', durationDays: 2, crew: 'solo', distance: 8, packWeight: 5, tripName: 'Weekend Escape' },
      'peak-challenge': { origin: smartOrigins['peak-challenge'], dest: 'Summit Base Camp', activity: 'hike', durationDays: 1, crew: 'solo', distance: 15, packWeight: 10, tripName: 'Peak Challenge' },
      'scenic-views': { origin: smartOrigins['scenic-views'], dest: 'Overlook Point', activity: 'hike', durationDays: 3, crew: 'solo', distance: 25, packWeight: 8, tripName: 'Scenic Route' },
      'multi-day': { origin: smartOrigins['multi-day'], dest: 'Section Trailhead', activity: 'hike', durationDays: 5, crew: 'solo', distance: 50, packWeight: 15, tripName: 'Multi-Day Trek' }
        }[selectedPreset];
        if (!presetData) return;

        // Surprise Me activity: MIX behavior (user request) — mostly the
        // preset's own activity, occasionally the user's most-used one
        // from trip history (so a "surprise" can nod to their favorite
        // without repeating it every time). ~1 in 4 picks the favorite.
        // A REAL built-in activity, asked of the ONE shared grade table
        // (`activityGrade` is empty for anything the app does not know, which
        // is exactly the membership test this used to run against the retired
        // ACTIVITY_INTENSITY global).
        if (history && history.topActivity && activityGrade(history.topActivity)
            && tdActivityAvailable(history.topActivity)
            && Math.random() < SURPRISE_FAVORITE_CHANCE) {
          presetData.activity = history.topActivity;
        }
        if (history && history.topCrew) {
          presetData.crew = history.topCrew;
        }
        // Quick presets are activity-aware (user request): never generate a
        // trip in an activity the user has disabled via the Activities
        // customization plugin — remap the mood's archetype activity to the
        // first available one (defaults first, then the user's custom
        // activity).
        if (!tdActivityAvailable(presetData.activity)) {
          presetData.activity = tdFirstAvailableActivity();
        }

        var state = tdGetState();      state.origin = presetData.origin;
      state.destination = presetData.dest || '';
      state.activity = presetData.activity;
      state.intensity = tdIntensityFor(presetData.activity);
      state.durationSource = '';
      state.durationDays = presetData.durationDays;
      // Surprise Me seeds a smart start date for its mood too: weekend moods
      // start Saturday sunrise (or NOW on the weekend), day-trip moods today
      // at sunrise, 3-day Friday, 5-day Monday.
      state.startSource = '';
      state.startDate = tdStartISOForPreset(presetData.durationDays);
      state.crew = presetData.crew;
      state.distance = presetData.distance || 0;
      state.packWeight = presetData.packWeight || 0;
      // Surprise Me supplies an explicit trip name → auto-naming may resume.
      globalThis.tdAutoNameDisabled = false;
      state.tripName = presetData.tripName || '';
      state.forecastSource = 'live';

      tdSetField(el, 'origin', presetData.origin);
      if (presetData.dest) tdSetField(el, 'destination', presetData.dest);
      tdSetField(el, 'activity', presetData.activity);
      tdSetDuration(el, presetData.durationDays);
      if (presetData.distance) tdSetField(el, 'distance', presetData.distance);
      if (presetData.tripName) tdSetField(el, 'tripName', presetData.tripName);
      tdRenderCrewMembers(el);
      tdSyncActivityGrid(el, presetData.activity);

        var allPresets = el.querySelectorAll('#td-presets .td-preset');
        allPresets.forEach(function (p) { p.setAttribute('aria-pressed', 'false'); p.classList.remove('active'); });

        state.forecastSource = 'live';
        tdSetWeatherService('live');
        // Suppress the amber flash — an AI-generated surprise trip is
        // prefilling, not a manual edit.
        globalThis.tdSuppressFlash = true;
        tdRefreshCompletion(el, state);
        globalThis.tdSuppressFlash = false;
        tdScheduleInspectorRefresh(el);
        // Preset-first: the AI-generated trip is a starting point — values
        // land in state + the summary, and any still-missing required
        // sections expand with the amber attention highlight (A1). The
        // presets banner steps aside (collapses).
        tdSetStartingPoint(el, true, { expand: [], attention: true });
        tdRevealMissingRequired(el, tdGetState());
        tdSetPresetsBanner(el, true);
        // Inline picked-preset label (replaces the toast that floated over
        // the sticky CREATE TRIP bar).
        tdShowPickedPreset(el, tdResolveBadgeText('designer.preset.surprise', 'Surprise Me'));

        if (typeof window.globalCloseSharedModal === 'function') {
          window.globalCloseSharedModal('smc-surprise-me');
        }
      });
    }
  }

  // Expose the open function on window so the preset click handler can call it.
  window.__tdOpenSurpriseModal = openSurpriseModal;
};;
