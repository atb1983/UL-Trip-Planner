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
  var tt = function (key, fallback) {
    return (typeof globalThis.tdI18nText === 'function') ? globalThis.tdI18nText(key, fallback) : fallback;
  };

  // The user's home base, read ONCE here and again per generate. With none
  // saved the trip has no start point, and the modal says so up front instead
  // of producing a trip that silently fails its own required fields.
  function readHomeOrigin() {
    var homeOrigin = '';
    try {
      var userLoc = tdGetAvailableUserLocation();
      homeOrigin = (typeof localStorage !== 'undefined' && localStorage.getItem('user_location_name'))
        || (userLoc && (userLoc.locationName || userLoc.name))
        || (typeof localStorage !== 'undefined' && localStorage.getItem('ul_user_location_name'))
        || (typeof window !== 'undefined' && window.__userLastLocationName);
    } catch (_) {}
    return homeOrigin || '';
  }

  // The mood options ARE the suggestion archetypes, not a second table: one
  // definition of "Peak Challenge" now serves both the quick-preset row and
  // this modal, so the two surfaces cannot drift apart (user report: the moods
  // and the chips were offering the same four trips twice, with different
  // numbers and hardcoded English titles).
  var MOOD_ARCHETYPE = {
    'weekend-relax': 'relax',
    'peak-challenge': 'challenge',
    'scenic-views': 'scenic',
    'multi-day': 'expedition'
  };
  var MOODS = ['weekend-relax', 'peak-challenge', 'scenic-views', 'multi-day'];

  function archetypeById(id) {
    var list = (typeof tdSuggestionArchetypes === 'function') ? tdSuggestionArchetypes() : [];
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].id === id) return list[i];
    }
    return null;
  }

  function moodArchetype(moodId) {
    return archetypeById(MOOD_ARCHETYPE[moodId] || '');
  }

  function moodLabel(moodId) {
    var key = MOOD_ARCHETYPE[moodId] || '';
    var arch = archetypeById(key);
    return tdResolveBadgeText('designer.preset.suggest.' + key, arch ? arch.name : '');
  }

  // What a mood will actually produce, in two words: the trip's activity and
  // its days. Two equal cards with only a mood NAME said nothing about the
  // difference between "Peak Challenge" and "Expedition Lite"; the meta line
  // answers it without another decision or a wall of copy.
  function moodMeta(moodId) {
    var arch = moodArchetype(moodId);
    if (!arch) return '';
    var parts = [];
    var activity = arch.activity
      ? ((typeof tdActivityLabelI18n === 'function')
          ? tdActivityLabelI18n(arch.activity)
          : String(arch.activity))
      : '';
    if (activity) parts.push(activity);
    if (arch.durationDays) parts.push(arch.durationDays + 'd');
    return parts.join(' \u00B7 ');
  }

  function buildBodyHtml() {
    // ONE mood is already chosen when the modal opens, so the primary action
    // is usable immediately. A disabled Generate under four equal cards made
    // the user hunt for the step that unlocked it; picking a card is a choice,
    // and the choice has a sensible default.
    var chosen = selectedPreset || MOODS[0];
    return '' +
'<div class="ai-smc-body">' +
  '<p class="ai-smc-body-desc">' + tt('designer.ai.desc', "Pick a mood — we'll fill in the rest.") + '</p>' +
  (readHomeOrigin() ? '' :
    '<div class="ai-smc-note" role="note">⚠️ ' +
      tt('designer.ai.noHome', 'No home location saved — you will pick the start point on the map.') +
    '</div>') +
  // The destination comes from saved routes → favourite places → discovered
  // places, never from a generated name. With an empty pool there is no route
  // to show, so say that BEFORE the user presses Generate (user report: "I
  // generated a trip, where is the route?").
  (function () {
    var pool = [];
    try { pool = (typeof tdReadSuggestionDestinationPool === 'function') ? tdReadSuggestionDestinationPool() : []; } catch (_) {}
    return pool.length ? '' : '<div class="ai-smc-note" role="note">🧭 ' +
      tt('designer.ai.noSavedPlaces', 'No saved places yet — you will set the destination on the map after generating.') +
    '</div>';
  })() +
  '<div class="ai-smc-opt-grid" role="group" aria-label="' + tt('designer.ai.moodsAria', 'Trip mood') + '">' +
    MOODS.map(function (moodId) {
      var arch = moodArchetype(moodId);
      var meta = moodMeta(moodId);
      var on = moodId === chosen;
      return '<button type="button" class="ai-smc-option' + (on ? ' selected' : '') + '"' +
          ' data-preset="' + moodId + '" aria-pressed="' + (on ? 'true' : 'false') + '">' +
        '<span class="ai-smc-option-emoji" aria-hidden="true">' + ((arch && arch.icon) || '🧭') + '</span>' +
        '<span class="ai-smc-option-txt">' +
          '<span class="ai-smc-option-name">' + moodLabel(moodId) + '</span>' +
          (meta ? '<span class="ai-smc-option-meta">' + _tdEsc(meta) + '</span>' : '') +
        '</span>' +
        '<span class="ai-smc-option-check" aria-hidden="true">✓</span>' +
      '</button>';
    }).join('') +
  '</div>' +
  '<button type="button" class="ai-smc-generate">' +
    tt('designer.ai.generate', 'Generate trip') +
  '</button>' +
'</div>';
  }

  var overlay = null;
  var selectedPreset = null;

  function openSurpriseModal() {
    if (typeof window.globalShowSharedModal !== 'function') return;
    // Keep a re-open on the same mood; a first open starts on the first card.
    if (!selectedPreset) selectedPreset = MOODS[0];
    overlay = window.globalShowSharedModal({
      id: 'smc-surprise-me',
      icon: '🪄',
      title: tdResolveBadgeText('designer.ai.title', 'What kind of trip?'),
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

    // Generate — and re-generate, from the result panel's "Try another". ONE
    // place turns the chosen mood into a trip and returns the facts the result
    // panel states, so the user sees what was picked (the modal used to close
    // with no explanation of the draw).
    function generateTrip(avoid) {
        if (!selectedPreset) return null;
        // Fetch the canvas fresh on each click (not from closure) so
        // re-mounts don't operate on a stale DOM reference.
        var el = (typeof document !== 'undefined') ? document.getElementById('tripdesigner-view') : null;
        if (!el) return null;
        var history = tdReadTripHistory();
        var homeOrigin = readHomeOrigin();
        // ONE weighted pick for Surprise Me's activity: the user's trip-count
        // frequency is the weight, the mood's own archetype keeps a residual
        // weight of 1 (so a long history cannot make the chosen mood
        // meaningless), and the pool is what the user can really take
        // (tdActivityAvailable). It is never empty — with nothing to weigh,
        // the mood's archetype wins. `activityGrade` is the membership test
        // for a REAL built-in activity (it is empty for anything the app does
        // not know).
        // `avoidActivity` is the previous draw, handed in by "Try another":
        // when a second candidate exists, drop the last one so the re-roll is
        // a visible change instead of the same card again.
        var pickWeightedActivity = function (archetype, hist, avoidActivity) {
          var counts = (hist && hist.activityCounts) ? hist.activityCounts : null;
          var pool = ['walk', 'hike', 'cycle', 'run'];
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
          if (avoidActivity) {
            var alts = [];
            for (var ai = 0; ai < candidates.length; ai++) {
              if (candidates[ai].activity !== avoidActivity) alts.push(candidates[ai]);
            }
            // A one-activity pool still has to draw something.
            if (alts.length) candidates = alts;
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
        // The chosen mood's SHAPE comes from the shared archetype table. No
        // demo crew names (same rule as the suggested presets): Surprise Me
        // fills structure, crew stays 'solo' until chosen.
        var archetype = moodArchetype(selectedPreset);
        if (!archetype) return null;
        var presetData = {
          activity: archetype.activity,
          durationDays: archetype.durationDays,
          crew: 'solo',
          distance: archetype.distance,
          packWeight: archetype.packWeight,
          tripName: moodLabel(selectedPreset)
        };
        presetData.origin = homeOrigin;

        presetData.activity = pickWeightedActivity(presetData.activity, history, avoid && avoid.activity);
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
        // Same rule as the activity: never hand the re-roll the place it just
        // showed when there is another saved place to show instead.
        if (avoid && avoid.destination && destPool.length > 1) {
          var otherPlaces = [];
          for (var dpi = 0; dpi < destPool.length; dpi++) {
            if (destPool[dpi].name !== avoid.destination) otherPlaces.push(destPool[dpi]);
          }
          if (otherPlaces.length) destPool = otherPlaces;
        }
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
        // land in state + the summary. EVERY form section opens (user
        // request: picking a trip idea expands Where / What / Who / When),
        // and any still-missing required ones keep the amber attention
        // highlight (A1). The presets banner steps aside (collapses).
        tdSetStartingPoint(el, true, {
          expand: TD_FORM_SECTION_IDS.slice(),
          attention: true
        });
        tdRevealMissingRequired(el, tdGetState());
        tdSetPresetsBanner(el, true);
        // Inline picked-preset label (replaces the toast that floated over
        // the sticky CREATE TRIP bar).
        tdShowPickedPreset(el, tdResolveBadgeText('designer.preset.surprise', 'Trip idea'));

        var applied = tdGetState();
        return {
          activity: applied.activity,
          destination: applied.destination || '',
          durationDays: applied.durationDays,
          distance: applied.distance,
          startDate: applied.startDate,
          origin: applied.origin || ''
        };
    }

    // ONE draw path for the first Generate and for every "Try another". It
    // remembers the last facts so a re-roll can avoid repeating them, and so
    // the result can say when nothing else is available instead of looking
    // dead (user report: "Try another doesn't work"). `draw(true)` is the
    // re-roll; the first Generate passes false and never shows that note.
    var lastFacts = null;
    function draw(avoidPrevious) {
      var previous = avoidPrevious ? lastFacts : null;
      var facts = generateTrip(previous);
      if (!facts) return;
      lastFacts = facts;
      renderResult(facts, previous);
    }
    if (genBtn) {
      genBtn.addEventListener('click', function () { draw(false); });
    }

    function startLabel(iso) {
      if (!iso) return '';
      try {
        var d = new Date(iso);
        if (isNaN(d.getTime())) return '';
        return d.toLocaleString(undefined, {
          weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'
        });
      } catch (_) { return ''; }
    }

    // The review step: what the draw produced, a re-roll with the same mood,
    // and a way out. Replaces the body, so the mood grid cannot be used to
    // re-select while the result is on screen.
    function renderResult(facts, previous) {
      var body = (overlay && overlay.querySelector) ? overlay.querySelector('.ai-smc-body') : null;
      if (!body) return;
      var row = function (label, value) {
        if (!value) return '';
        return '<div class="ai-smc-result-row"><dt>' + label + '</dt><dd>' + _tdEsc(value) + '</dd></div>';
      };
      var activityLabel = (typeof tdActivityLabelI18n === 'function')
        ? tdActivityLabelI18n(facts.activity)
        : String(facts.activity || '');
      var distance = (typeof facts.distance === 'number' && facts.distance > 0)
        ? facts.distance + ' km' : '';
      var duration = (typeof facts.durationDays === 'number' && facts.durationDays > 0)
        ? facts.durationDays + 'd' : '';
      var resultArch = moodArchetype(selectedPreset);
      body.innerHTML = '' +
        '<div class="ai-smc-result" role="status">' +
          '<div class="ai-smc-result-head">' +
            '<span class="ai-smc-result-emoji" aria-hidden="true">' + ((resultArch && resultArch.icon) || '🧭') + '</span>' +
            '<div class="ai-smc-result-head-txt">' +
              '<div class="ai-smc-result-title">' + tt('designer.ai.resultTitle', 'Your trip is ready') + '</div>' +
              '<div class="ai-smc-result-mood">' + _tdEsc(moodLabel(selectedPreset)) + '</div>' +
            '</div>' +
          '</div>' +
          '<dl class="ai-smc-result-rows">' +
            row(tt('designer.ai.factActivity', 'Activity'), activityLabel) +
            row(tt('designer.ai.factDestination', 'Destination'),
              facts.destination || tt('designer.ai.pickOnMap', 'Pick one on the map')) +
            row(tt('designer.ai.factDuration', 'Duration'), duration) +
            row(tt('designer.ai.factDistance', 'Distance'), distance) +
            row(tt('designer.ai.factStart', 'Start'), startLabel(facts.startDate)) +
          '</dl>' +
          (facts.origin ? '' : '<div class="ai-smc-note" role="note">⚠️ '
            + tt('designer.ai.noHome', 'No home location saved — you will pick the start point on the map.') + '</div>') +
          (facts.destination ? '' : '<div class="ai-smc-note" role="note">🧭 '
            + tt('designer.ai.noSavedPlaces', 'No saved places yet — you will set the destination on the map after generating.') + '</div>') +
          // A re-roll with nothing else to offer used to repaint the same facts
          // silently, so the button read as broken. State it instead.
          (previous && previous.activity === facts.activity
            && (previous.destination || '') === (facts.destination || '')
            ? '<div class="ai-smc-note" role="note">🔄 '
              + tt('designer.ai.sameDraw', 'Nothing else to draw from your saved places yet — try another mood, or add a place to your favourites.') + '</div>'
            : '') +
          '<div class="ai-smc-actions">' +
            '<button type="button" class="ai-smc-retry">' + tt('designer.ai.tryAnother', 'Try another') + '</button>' +
            '<button type="button" class="ai-smc-generate ai-smc-done">' + tt('designer.ai.done', 'Done') + '</button>' +
          '</div>' +
        '</div>';
      var retry = body.querySelector('.ai-smc-retry');
      if (retry) {
        retry.addEventListener('click', function () { draw(true); });
      }
      var done = body.querySelector('.ai-smc-done');
      if (done) {
        done.addEventListener('click', function () {
          if (typeof window.globalCloseSharedModal === 'function') {
            window.globalCloseSharedModal('smc-surprise-me');
          }
        });
      }
      if (retry && typeof retry.focus === 'function') {
        try { retry.focus(); } catch (_) { /* focus is best-effort */ }
      }
    }
  }

  // Expose the open function on window so the preset click handler can call it.
  window.__tdOpenSurpriseModal = openSurpriseModal;
};;
