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
        // ONE weighted pick for Surprise Me's activity: the user's trip-count
        // frequency is the weight, the mood's own archetype keeps a residual
        // weight of 1 (so a long history cannot make the chosen mood
        // meaningless), and the pool is what the user can really take
        // (tdActivityAvailable). It is never empty — with nothing to weigh,
        // the mood's archetype wins. `activityGrade` is the membership test
        // for a REAL built-in activity (it is empty for anything the app does
        // not know).
        var pickWeightedActivity = function (archetype, hist) {
          var counts = (hist && hist.activityCounts) ? hist.activityCounts : null;
          var pool = ['walk', 'hike', 'run', 'cycle'];
          if (tdActivityAvailable('custom')) pool.push('custom');
          var candidates = [];
          for (var pi = 0; pi < pool.length; pi++) {
            var candidate = pool[pi];
            if (!tdActivityAvailable(candidate)) continue;
            if (candidate !== 'custom' && !activityGrade(candidate)) continue;
            var weight = counts ? (Number(counts[candidate]) || 0) : 0;
            if (candidate === archetype) weight += 1;
            if (weight > 0) candidates.push({ activity: candidate, weight: weight });
          }
          if (!candidates.length) return archetype;
          var total = 0;
          for (var ti = 0; ti < candidates.length; ti++) total += candidates[ti].weight;
          var roll = Math.random() * total;
          for (var ci = 0; ci < candidates.length; ci++) {
            roll -= candidates[ci].weight;
            if (roll < 0) return candidates[ci].activity;
          }
          return candidates[candidates.length - 1].activity;
        };

        // Mood archetypes. The mood supplies the trip's SHAPE (duration,
        // distance, pack weight) and its residual activity; the destination,
        // activity, length, name and start are all derived from the user's own
        // data below (user request: no dummy US fallbacks, no invented places).
        var presetData = {
      // No demo crew names (same rule as the suggested presets above):
      // Surprise Me fills structure, crew stays 'solo' until chosen.
      'weekend-relax': { activity: 'walk', durationDays: 2, crew: 'solo', distance: 8, packWeight: 5, tripName: 'Weekend Escape' },
      'peak-challenge': { activity: 'hike', durationDays: 1, crew: 'solo', distance: 15, packWeight: 10, tripName: 'Peak Challenge' },
      'scenic-views': { activity: 'hike', durationDays: 3, crew: 'solo', distance: 25, packWeight: 8, tripName: 'Scenic Route' },
      'multi-day': { activity: 'hike', durationDays: 5, crew: 'solo', distance: 50, packWeight: 15, tripName: 'Multi-Day Trek' }
        }[selectedPreset];
        if (!presetData) return;
        presetData.origin = homeOrigin;

        presetData.activity = pickWeightedActivity(presetData.activity, history);
        // Belt and braces (user request): a Surprise Me trip can never land on
        // an activity the user has disabled — the mood's archetype is remapped
        // to the first one the app can actually express.
        if (!tdActivityAvailable(presetData.activity)) {
          presetData.activity = tdFirstAvailableActivity();
        }

        // Destination from the ONE stored-place pool (user request): saved
        // routes → favourite places → discovered places, picked at random. The
        // mood deliberately does NOT filter it — stored places carry no
        // terrain/elevation metadata to filter on. An empty pool leaves the
        // destination EMPTY: the app never invents a place (the old mood
        // placeholders — 'Trailhead Vista', 'Summit Base Camp', … — are gone).
        var destPool = (typeof tdReadSuggestionDestinationPool === 'function')
          ? tdReadSuggestionDestinationPool() : [];
        var destPick = destPool.length ? destPool[Math.floor(Math.random() * destPool.length)] : null;
        presetData.dest = destPick ? destPick.name : '';
        presetData.destDistance = destPick ? destPick.distance : 0;

        // Duration/distance from the user's own pace: the SAME tuner the
        // suggested chips use, so the two adaptive surfaces cannot disagree
        // about what this mood means for this user (a stored route's measured
        // distance wins; otherwise the archetype's per-day pace scales with
        // the tuned duration).
        tdTuneSuggestionShape(presetData, history);
        if (history && history.topCrew) {
          presetData.crew = history.topCrew;
        }

        var state = tdGetState();      state.origin = presetData.origin;
      state.destination = presetData.dest || '';
      // The pool name IS the destination's own name: the placement seam below
      // turns it into a positioned point (a saved route answers immediately,
      // else the canonical forward geocode), so the trip chain never carries a
      // label with no coordinates.
      state.destinationName = presetData.dest || '';
      state.activity = presetData.activity;
      // A weighted pick can land on 'custom': hydrate the saved definition so
      // the Custom option renders the user's own activity name rather than a
      // bare 'Custom' (the required-field check also needs the name).
      if (presetData.activity === 'custom' && !(state.customActivityName || '').trim()) {
        var customDef = tdLoadCustomActivity();
        if (customDef) {
          state.customActivityName = customDef.name || '';
          state.customIntensity = customDef.intensity || '';
        }
      }
      if (presetData.activity === 'custom' && typeof tdRenderCustomActivityOpt === 'function') {
        tdRenderCustomActivityOpt(el);
      }
      // The grade is asked of the CANONICAL resolver with the whole state — a
      // custom activity is graded by customIntensity, never by its fallback.
      state.intensity = tdIntensityFor(state);
      state.durationSource = '';
      state.durationDays = presetData.durationDays;
      // Start: the mood's weekday shape (weekend → Saturday, 3-day → Friday,
      // 5-day → Monday, day trip → today) refined with the app's OWN safest-
      // departure rule — sunrise plus the activity's own buffer, pulled earlier
      // when the forecast is hot. That is the same rule the 🛡️ Recommended
      // chip applies, so a Surprise Me trip never starts in the dark or in
      // midday heat; tdStartISOForPreset still supplies the day.
      state.startSource = '';
      state.startDate = tdStartISOForPreset(presetData.durationDays);
      var recStart = (typeof tdRecommendedStartInfo === 'function') ? tdRecommendedStartInfo(state) : null;
      if (recStart && recStart.iso) state.startDate = recStart.iso;
      state.crew = presetData.crew;
      state.distance = presetData.distance || 0;
      state.packWeight = presetData.packWeight || 0;
      // Name from the trip's own activity + destination (user request): the
      // designer's ONE naming rule does the work — never a hardcoded mood
      // label. The mood's own label remains only as the fallback for a trip
      // there is nothing to name it after yet.
      globalThis.tdAutoNameDisabled = false;
      state.tripName = '';
      if (typeof tdAutoGenerateTripName === 'function') {
        try { tdAutoGenerateTripName(el, state); } catch (_) { /* naming is best-effort */ }
      }
      if (!state.tripName) state.tripName = presetData.tripName || '';
      presetData.tripName = state.tripName;
      state.forecastSource = 'live';

      tdSetField(el, 'origin', presetData.origin);
      // Land the destination label, then ask the placement seam for its
      // POSITION: a pool destination is a name (a saved route / favourite /
      // discovered place), and a point with no coordinates is a point the trip
      // chain drops. An empty pool clears the field rather than leaving the
      // previous trip's destination in the form while the state says none.
      tdSetField(el, 'destination', presetData.dest || '');
      tdSetField(el, 'activity', presetData.activity);
      tdSetDuration(el, presetData.durationDays);
      if (presetData.distance) tdSetField(el, 'distance', presetData.distance);
      if (presetData.tripName) tdSetField(el, 'tripName', presetData.tripName);
      tdRenderCrewMembers(el);
      tdSyncActivityGrid(el, presetData.activity);
      if (presetData.dest && typeof tdPlaceNamedTripPoints === 'function') {
        try { tdPlaceNamedTripPoints(el, state); } catch (_) { /* best-effort — the label still lands */ }
      }
      if (typeof tdRefreshWhenSummary === 'function') tdRefreshWhenSummary(el);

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
