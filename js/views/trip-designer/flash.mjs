/* flash.mjs — TripDesigner helper functions (decomposed from monolith).
 * Shared state lives in ./state.mjs (globalThis). Functions are attached to
 * globalThis so bare calls resolve in real ES modules.
 */
globalThis.tdGetActiveRequiredFields = function tdGetActiveRequiredFields() {
  var fields = REQUIRED_FIELDS_BASE.slice();
  if (!tdIsPluginEnabled('adventureTeam')) {
    fields = fields.filter(function (f) { return f !== 'crew'; });
  }
  return fields;
};

globalThis.tdRequiredSectionForField = function tdRequiredSectionForField(field) {
  if (field === 'origin' || field === 'destination') return '#td-sec-where';
  if (field === 'activity') return '#td-sec-what';
  if (field === 'crew') return '#td-sec-who';
  if (field === 'startDate' || field === 'durationDays') return '#td-sec-when';
  return null;
};

// The missing-field list the section attention pass and the "Next — fill …"
// callout both walk. It DELEGATES to tdFieldFilled (required.mjs) instead of
// re-testing the fields here: the two copies agreed on most fields but not on
// `origin` (this one read `!!state[f]`, so a name-shaped start counted as
// missing), which is exactly how a section badge could read `✓ Set` while the
// counter above it still counted the field. One rule, one answer.
globalThis.tdMissingRequiredFields = function tdMissingRequiredFields(state) {
  var missing = [];
  if (!state) return missing;
  var req = tdGetActiveRequiredFields();
  for (var i = 0; i < req.length; i++) {
    if (!tdFieldFilled(state, req[i])) missing.push(req[i]);
  }
  return missing;
};

globalThis.tdRefreshRequiredAttention = function tdRefreshRequiredAttention(canvasEl, state) {
  if (!canvasEl) return;
  var missing = tdAttentionEnabled ? tdMissingRequiredFields(state) : [];
  var missingSet = {};
  for (var i = 0; i < missing.length; i++) {
    var sec = tdRequiredSectionForField(missing[i]);
    if (sec) missingSet[sec] = true;
  }
  for (var j = 0; j < TD_FORM_SECTION_IDS.length; j++) {
    var secEl = canvasEl.querySelector(TD_FORM_SECTION_IDS[j]);
    if (!secEl || !secEl.classList) continue;
    secEl.classList.toggle('td-sec-needs-attention', !!missingSet[TD_FORM_SECTION_IDS[j]]);
  }
  // User request: a start date that has already passed turns the WHOLE
  // When section red (td-sec-past-start) — the mandatory When plan is in
  // an invalid state, so the section reads as not-completed until a
  // future start is picked (the red pill flag alone was easy to miss).
  var whenEl = canvasEl.querySelector('#td-sec-when');
  if (whenEl && whenEl.classList) {
    whenEl.classList.toggle('td-sec-past-start', tdWhenStartIsPast(state));
  }
};

/**
 * The journey band states the STAGE the designer is at, and in the designer
 * that stage is readiness: Plan is complete only once every required field is
 * answered — the SAME predicate the deploy CTA enables on (tdAllRequiredComplete)
 * — and until then the trip is still at Plan, not at Brief.
 *
 * Why it is driven rather than resolved once: the band used to be rendered at
 * the designer's fixed stage, so it wore the green ✓ on Plan (and highlighted
 * Brief as the stage the user was on) while the CTA beside it sat disabled —
 * two pieces of chrome disagreeing about whether the plan was done (user
 * report). Reading the readiness means the band flips in the same pass that
 * flips the button, so they cannot disagree.
 *
 * A past-start date is a blocked case like any other incomplete required field:
 * the CTA is disabled there too, and the deploy hint names the field that has
 * to change. The band reads the same "all required complete" the counter and
 * the disabled state read, so a trip that cannot launch does not claim its
 * planning step is done.
 *
 * Re-rendered through the component's html() rather than patched class by
 * class, so the classes a step ships can never drift from the stage it states
 * (one markup owner). Written only when the stage CHANGES: this runs from
 * tdRefreshCompletion, i.e. on every field edit.
 */
globalThis.tdRefreshPrepSteps = function tdRefreshPrepSteps(canvasEl, state) {
  var tp = (typeof window !== 'undefined') ? window.TripPrepSteps : null;
  if (!tp || typeof tp.html !== 'function' || typeof tp.setStage !== 'function') return; // no component, no band
  // The band's LOOKUP hook is `data-prep-steps`, not its id: the host names the
  // id (`td-prep-steps`) and an id is a document-unique name, not an identity —
  // reaching for it here made this refresh look like it owned a private copy of
  // the band. The query is scoped to `.canvas-head-lead`, the designer's own head
  // group, so a completion pass handed a wider root (the canvas) still resolves
  // the ONE band instead of something else's.
  var SEL = '.canvas-head-lead [data-prep-steps]';
  // Same root hazard the pill labels carry: the completion pass is handed the
  // canvas on its own call paths and something else on others, so resolve the
  // band against the canvas whenever the given root lacks it.
  var root = canvasEl;
  if (!root || typeof root.querySelector !== 'function'
      || !root.querySelector(SEL)) {
    if (typeof document !== 'undefined') {
      root = document.getElementById('shell-canvas') || document.getElementById('td-canvas') || root;
    }
  }
  if (!root || typeof root.querySelector !== 'function') return;
  var band = root.querySelector(SEL);
  if (!band) return;
  var ready = (typeof tdAllRequiredComplete === 'function') && tdAllRequiredComplete(state);
  var stage = ready ? tp.DESIGNER_STAGE : tp.DESIGNER_STAGE_INCOMPLETE;
  // The swap is the COMPONENT's, not this file's: `setStage` owns how a band on
  // the page is re-stated and is a no-op when the stage is already right (this
  // runs on every field edit). The Active Trip calls the same function, so both
  // surfaces state a stage the one way — which is the point, since two private
  // swaps over one shared band is how they drifted.
  tp.setStage(band, stage);
};

globalThis.tdRefreshNextStep = function tdRefreshNextStep(canvasEl, state) {
  if (!canvasEl) return;
  var callout = canvasEl.querySelector('#td-next-step');
  var textEl = canvasEl.querySelector('#td-next-step-text');
  var missingSecs = [];
  var missing = tdAttentionEnabled ? tdMissingRequiredFields(state) : [];
  for (var i = 0; i < missing.length; i++) {
    var sec = tdRequiredSectionForField(missing[i]);
    if (sec && missingSecs.indexOf(sec) === -1) missingSecs.push(sec);
  }
  // Mark the first visible missing section as the next target (skip
  // plugin-hidden sections like Who when adventureTeam is off).
  var firstTarget = null;
  for (var j = 0; j < missingSecs.length; j++) {
    var secEl = canvasEl.querySelector(missingSecs[j]);
    if (!secEl || (secEl.style && secEl.style.display === 'none')) continue;
    firstTarget = secEl;
    break;
  }
  for (var k = 0; k < TD_FORM_SECTION_IDS.length; k++) {
    var sEl = canvasEl.querySelector(TD_FORM_SECTION_IDS[k]);
    if (!sEl || !sEl.classList) continue;
    sEl.classList.toggle('td-next-target', sEl === firstTarget);
  }
  if (!callout || !textEl) return;
  if (!firstTarget) {
    // Idempotent — tdRefreshCompletion runs on every form change.
    if (callout.getAttribute('hidden') === null) callout.setAttribute('hidden', '');
    if (textEl.textContent) textEl.textContent = '';
    return;
  }
  // Label: "Next — fill Where, What" — name the still-missing sections so
  // the handoff is explicit, not just a generic nudge. Resolve each section
  // name from its i18n title key (deterministic, works in real DOM + tests)
  // rather than scraping the rendered header text.
  var SECTION_TITLE_KEYS = {
    '#td-sec-where': 'designer.where.title',
    '#td-sec-what': 'designer.what.title',
    '#td-sec-who': 'designer.who.title',
    '#td-sec-when': 'designer.when.title',
    '#td-sec-details': 'designer.details.title'
  };
  var names = [];
  for (var m = 0; m < missingSecs.length; m++) {
    var key = SECTION_TITLE_KEYS[missingSecs[m]];
    var name = key ? tdResolveBadgeText(key, '') : '';
    if (name && names.indexOf(name) === -1) names.push(name);
  }
  var label = tdResolveBadgeText('designer.nextstep.label',
    'Next — fill the highlighted sections');
  var text = names.length ? label + ': ' + names.join(', ') : label;
  // Idempotent write — tdRefreshCompletion runs on every form change;
  // avoid pointless live-region churn when nothing changed (mirrors the
  // sticky-hint guard below).
  if (textEl.textContent !== text) textEl.textContent = text;
  if (callout.getAttribute('hidden') !== null) callout.removeAttribute('hidden');
};

globalThis.tdRefreshSectionPeeks = function tdRefreshSectionPeeks(canvasEl, state) {
  if (!canvasEl || !state) return;
  var notSet = tdResolveBadgeText('designer.sec.peek.notSet', 'Not set');
  // Plugin-hidden sections (What/Who) are display:none with their header —
  // skip them for consistency with the badge pass in tdRefreshCompletion.
  var hiddenPeeks = [];
  if (!tdIsPluginEnabled('adventureTeam')) hiddenPeeks.push('who');
  var setText = function (selector, text, optional) {
    var el = canvasEl.querySelector(selector);
    if (!el) return;
    // Required peeks fall back to the muted "Not set" hint in one write
    // (no intermediate empty DOM mutation); optional details stays silent.
    el.textContent = (text || (optional ? '' : notSet));
  };

  // Where — origin (+ destination when set). A LOADED route takes over the
  // peek: the route name + stops read at a glance without expanding.
  //
  // "Loaded" is the canvas-local applied handle (`canvasEl._tdRoute`), the same
  // observable the map card, the offline card's bbox and the WHERE route bar
  // read — NOT `state.routeId`. That field is only the trip's ASSOCIATION, and
  // it deliberately survives a reopen so a re-save keeps it: keying the peek on
  // it announced "🗺️ Ridge Loop · 2 stops" over a designer that had no route
  // loaded, which is the same disagreement between surfaces the user reported.
  var appliedRoute = (canvasEl && canvasEl._tdRoute) ? canvasEl._tdRoute : null;
  // A nameless handle is not a route the peek can name — fall through to the
  // chain rather than printing "🗺️  · 2 stops".
  var routeLabel = appliedRoute ? (appliedRoute.name || state.routeName || '') : '';
  var whereParts = [];
  if (routeLabel) {
    var rStops = Math.max(0, (state.destinations ? state.destinations.length : 0));
    whereParts.push('🗺️ ' + routeLabel + (rStops > 0 ? ' · ' + rStops + ' ' + (typeof tdResolveBadgeText === 'function' ? tdResolveBadgeText('designer.route.stopsPeek', 'stops') : 'stops') : ''));
    if (state.roundTrip) whereParts.push(tdResolveBadgeText('designer.where.shape.peekRoundTrip', '↺ return'));
  } else {
    if (state.origin) whereParts.push(tdFormatLocation(state.originName || state.origin));
    // The stops sit BETWEEN the two ends they were added between. Printing only
    // start ➔ end claimed a route this trip does not have — the Where pills and
    // the Conditions card both show the stop, while the header denied it (user
    // report 2026-11: the Where peek read "ciudad real, es ➔ madrid" over a trip
    // that is ciudad real → pozuelo de calatrava → madrid). Travel order, the
    // same one the pills chain uses; `.td-sec-peek` ellipsizes an over-long
    // chain at 260px, so the header never grows to hold it.
    if (state.destinations && state.destinations.length) {
      for (var _wpPeek = 0; _wpPeek < state.destinations.length; _wpPeek++) {
        var _wpName = state.destinations[_wpPeek];
        if (_wpName) whereParts.push('➔ ' + tdFormatLocation(_wpName));
      }
    }
    if (state.destination) {
      whereParts.push('➔ ' + tdFormatLocation(state.destination));
      if (state.roundTrip) whereParts.push('↺');
    }
  }
  setText('[data-peek="where"]', whereParts.join(' '));

  // What — activity + intensity (custom uses the typed name).
  var whatEl = canvasEl.querySelector('[data-peek="what"]');
  if (whatEl) {
    if (state.activity) {
      var actLabel = state.activity === 'custom'
        ? ((state.customActivityName || '').trim() || 'Custom')
        : tdActivityChipLabel(state.activity);
      var intKey = tdIntensityFor(state);
      var intLabel = (typeof tdIntensityLabel === 'function') ? tdIntensityLabel(intKey) : (intKey || '');
      var intIcon = (typeof tdIntensityIconSvg === 'function') ? tdIntensityIconSvg(intKey) : '';
      var esc = (typeof tdEsc === 'function') ? tdEsc : function (s) {
        return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
      };
      whatEl.innerHTML = esc(actLabel) + (intLabel ? ' <span class="td-peek-sep" aria-hidden="true">·</span> ' + intIcon + '<span class="td-peek-intensity">' + esc(intLabel) + '</span>' : '');
    } else {
      whatEl.textContent = notSet;
    }
  }

  // Who — crew names.
  setText('[data-peek="who"]', tdCrewPeekLabel(state));

  // When — start date + duration.
  var whenParts = [];
  if (state.startDate) whenParts.push(tdFormatDate(state.startDate));
  if (typeof state.durationDays === 'number' && state.durationDays >= DURATION_MIN) {
    // Shape-aware label: an overnight plan's stored fraction would otherwise
    // read as "Quick Trip" on this peek (same `source` the summary row passes).
    whenParts.push(tdDurationLabel(state.durationDays, state.durationSource));
  }
  setText('[data-peek="when"]', whenParts.join(' · '));

  // Details — trip name / distance / notes (optional: silent when empty;
  // its own badge already communicates the optional state).
  var detParts = [];
  if (state.tripName) detParts.push(state.tripName);
  if (typeof state.distance === 'number' && state.distance > 0) {
    detParts.push((typeof tdFormatRouteDist === 'function')
      ? tdFormatRouteDist(state.distance)
      : (state.distance.toFixed(1) + ' km'));
  }
  if (state.notes) detParts.push('📝');
  setText('[data-peek="details"]', detParts.join(' · '), true);

  // Hidden plugin sections — leave their peek blank so no stale text lingers.
  for (var h = 0; h < hiddenPeeks.length; h++) {
    var hEl = canvasEl.querySelector('[data-peek="' + hiddenPeeks[h] + '"]');
    if (hEl) hEl.textContent = '';
  }
};

globalThis._tdFieldHome = function _tdFieldHome(field) {
  var state = tdGetState();
  if (field === 'origin') {
    return { name: state.originName || state.origin || '', lat: state.originLat, lon: state.originLon };
  }
  if (field === 'destination') {
    return { name: state.destinationName || state.destination || '', lat: state.destinationLat, lon: state.destinationLon };
  }
  var m = /^destination-(\d+)$/.exec(field || '');
  var idx = m ? parseInt(m[1], 10) - 1 : -1;
  var arrName = (state.destinations && idx >= 0 && state.destinations[idx]) ? state.destinations[idx] : '';
  return { name: state[field + 'Name'] || arrName || '', lat: null, lon: null };
};

globalThis.tdFlashCrewKeepOneNote = function tdFlashCrewKeepOneNote(canvasEl) {
  var subEl = canvasEl && canvasEl.querySelector ? canvasEl.querySelector('.td-field-sub') : null;
  if (!subEl) return;
  var msg = tdResolveBadgeText('designer.who.keepOne', 'Keep at least one adventurer');
  if (subEl._tdKeepOnePrev === undefined) subEl._tdKeepOnePrev = subEl.textContent;
  subEl.textContent = msg;
  clearTimeout(subEl._tdKeepOneMsgTimer);
  subEl._tdKeepOneMsgTimer = setTimeout(function () {
    if (subEl._tdKeepOnePrev !== undefined) {
      subEl.textContent = subEl._tdKeepOnePrev;
      subEl._tdKeepOnePrev = undefined;
    }
  }, 1500);
};

globalThis.tdRefreshDetailPillLabels = function tdRefreshDetailPillLabels(canvasEl) {
  // The pill lives in the CANVAS forms while the summary row lives in the
  // inspector, and the two are refreshed by one pass (tdRefreshTripSummary) —
  // which is handed the inspector root on one of its call paths. Resolve the
  // canvas whenever the root we were given does not host the pill, so the pass
  // that paints the row can never skip the pill by calling with the other root.
  var root = canvasEl;
  if (!root || typeof root.querySelector !== 'function'
      || (!root.querySelector('#td-distance-pill-val') && !root.querySelector('#td-distance-km-input'))) {
    if (typeof document !== 'undefined') {
      root = document.getElementById('shell-canvas') || document.getElementById('td-canvas') || root;
    }
  }
  if (!root || typeof root.querySelector !== 'function') return;
  // A distance/ascent/activity edit changes what the chosen window must hold,
  // so the WHEN pace note is re-read with this label pass — using the RESOLVED
  // root, because this pass is also called with the inspector, which hosts no
  // note (user request 2026-11-18). It reads the feasibility seam; it never
  // derives a pace of its own.
  try { tdRefreshWhenPaceNote(root); } catch (_) { /* best-effort */ }
  var state = tdGetState();
  // ONE distance reading for this pill AND the Trip Summary row
  // (tdTripDistanceLabel, form.mjs): the trip's own distance first, then the
  // manual chain. Private copies of that rule are how the two surfaces ended up
  // quoting different kilometres for one trip.
  var distPill = root.querySelector('#td-distance-pill-val');
  var distInput = root.querySelector('#td-distance-km-input');
  var label = (typeof tdTripDistanceLabel === 'function') ? tdTripDistanceLabel(state) : '';
  var noDist = (typeof tdResolveBadgeText === 'function' ? tdResolveBadgeText('designer.details.noDistance', 'No distance set') : 'No distance set');
  if (distInput) {
    // Editable metric pill. It shows the TRIP's distance, not just a typed one:
    // after start + destination are picked the field used to stay empty while
    // the route strip stated ≈13 km and the summary row stated 6.6 km (user
    // report 2026-11). The same shared resolver answers all three, and the
    // value stays editable — committing a different number makes it manual.
    var ownKm = (typeof state.distance === 'number' && isFinite(state.distance) && state.distance > 0) ? state.distance : 0;
    var derivedKm = (typeof tdTripDistanceLabel === 'function'
      && typeof tdTripDistanceLabel.km === 'function')
      ? Math.max(0, Number(tdTripDistanceLabel.km(state)) || 0) : 0;
    var shownKm = ownKm > 0 ? ownKm : derivedKm;
    var active = (typeof document !== 'undefined' && document.activeElement === distInput);
    if (!active) {
      distInput.value = shownKm > 0
        ? ((typeof _tdDistFmt === 'function') ? _tdDistFmt(shownKm) : String(shownKm))
        : '';
    }
    distInput.placeholder = '';
  }
  if (distPill) {
    distPill.textContent = label || noDist;
  }
  // Elevation gain (metric-pill): editable metres, keep placeholder empty.
  var elevPill = root.querySelector('#td-elevation-pill-val');
  var elevInput = root.querySelector('#td-elevation-m-input');
  var elevLabel = (typeof tdTripAscentLabel === 'function') ? tdTripAscentLabel(state) : '';
  var noElev = (typeof tdResolveBadgeText === 'function' ? tdResolveBadgeText('designer.details.noElevation', 'No elevation set') : 'No elevation set');
  if (elevInput) {
    var asc = (typeof state.ascent === 'number' && isFinite(state.ascent)) ? state.ascent : 0;
    var ascSet = state.ascentSet === true || asc > 0;
    var activeElev = (typeof document !== 'undefined' && document.activeElement === elevInput);
    if (!activeElev) elevInput.value = ascSet ? String(asc) : '';
    elevInput.placeholder = '';
  }
  if (elevPill) {
    elevPill.textContent = elevLabel || noElev;
  }
  // 📝 Notes character counter: the field's OWN maxlength is the limit and its
  // value is the count, so the reading is derived here rather than stored
  // (audit: maxlength=500 truncated a long note with no warning). Riding this
  // pass means mount, draft restore, Reset and every edit update it — the pass
  // already runs on all four.
  var notesField = root.querySelector('#td-notes');
  var notesCount = root.querySelector('#td-notes-count');
  if (notesField && notesCount) {
    var notesMax = parseInt(notesField.getAttribute('maxlength'), 10);
    var notesUsed = String(notesField.value === undefined || notesField.value === null ? '' : notesField.value).length;
    notesCount.textContent = String(notesUsed) + (notesMax > 0 ? '/' + notesMax : '');
  }
  // The condition strip shares the pass because it reads the SAME state the
  // pills do: a trip whose activity or duration just changed would otherwise
  // show pills that no longer describe it.
  if (typeof tdRefreshDetailConditions === 'function') tdRefreshDetailConditions(root, state);
};

globalThis.tdSetField = function tdSetField(canvasEl, field, value) {
  const state = tdGetState();

  // Helper: is this a location field (origin, destination, or extra stop)?
  var isLocationField = field === 'origin' || field === 'destination'
    || (typeof field === 'string' && /^destination-\d+$/.test(field));
  var isExtraDest = typeof field === 'string' && /^destination-\d+$/.test(field);

  // A location label holds TEXT. Three callers (Discovery's two Plan trip
  // buttons and Favourites' plan action) used to hand this seam the whole
  // `{lat, lon, name}` point, which stored an object: the auto-name then
  // stringified it and #td-title read "Leisurely Walk to [object Object]"
  // (user report 2026-11). The owners now pass the parts; this seam refuses to
  // store the shape again, so the label keeps the NAME and the numbers go where
  // every position reader looks for them (<field>Lat / <field>Lon).
  if (isLocationField && value && typeof value === 'object') {
    var pointName = String(value.name || value.label || '').trim();
    var pointLat = parseFloat(value.lat);
    var pointLon = parseFloat(value.lon);
    var hasPoint = isFinite(pointLat) && isFinite(pointLon);
    if (!isExtraDest && hasPoint) {
      state[field + 'Lat'] = pointLat;
      state[field + 'Lon'] = pointLon;
    }
    value = pointName || (hasPoint ? pointLat + ', ' + pointLon : '');
  }
  state[field] = value;

  if (isLocationField) {
    // A calculated (inline) route is DERIVED from this chain: changing a point
    // makes its geometry/stats stale, so drop it and let the map card offer
    // Calculate again. Library routes (an id) are untouched — they are the
    // trip's chosen route with their own Remove affordance.
    if (typeof tdInvalidateInlineRoute === 'function') tdInvalidateInlineRoute(canvasEl);
    var inputId;
    if (field === 'origin') inputId = '#td-origin';
    else if (field === 'destination') inputId = '#td-dest';
    else inputId = '#td-dest-extra-' + field.replace('destination-', '');

    // Add-stop flow: materialize the stop pill only when a location value
    // is actually being set (the trigger opens the picker instead of
    // appending an empty pill — the pill is created here on apply). The
    // guard is STATE-based (destinations array), not DOM-based: the
    // sandbox's appendChild isn't visible to querySelector, and the route
    // apply path calls tdAddExtraDestination first — a DOM check would
    // double-add. As long as the slot already exists in the array the
    // pill was (or will be) created by its own tdAddExtraDestination call.
    if (isExtraDest) {
      var matIdx = parseInt(field.replace('destination-', ''), 10) - 1;
      var alreadyTracked = !!(state.destinations && matIdx >= 0 && matIdx < state.destinations.length);
      if (!alreadyTracked) tdAddExtraDestination(canvasEl);
    }

    var input = canvasEl.querySelector(inputId);
    if (input) {
      // Prefer the display-friendly name over raw coordinates.
      var displayVal = value;
      var coordMatch = (value && typeof value === 'string')
        ? value.match(/^(-?\d+\.?\d*)\s*[,;\s]\s*(-?\d+\.?\d*)$/) : null;
      if (coordMatch) {
        var lat = parseFloat(coordMatch[1]);
        var lon = parseFloat(coordMatch[2]);
        // Store lat/lon only for origin and primary destination (not extra stops).
        if (field === 'origin' || field === 'destination') {
          state[field + 'Lat'] = lat;
          state[field + 'Lon'] = lon;
        }
        // A NAME, not a coordinate pair, is what this field should HOLD when we
        // already know one — and this is the single write path for every site
        // that sets a location (the mount's home-location prefill, the GPS
        // fallback, the draft resume, the edit round-trip, a loaded route's
        // first waypoint, the AI preset). Storing the pair here is what made the
        // Trip Dialer card print "38.9840,-3.9298" as a place name while the
        // name sat in `<field>Name` beside it; the reverse-geocode below used to
        // paper over it, so a failed or offline lookup left the coordinates as
        // the label for good.
        // Nothing is lost for origin / primary destination: the numbers are
        // stored numerically just above (`originLat`/`originLon`, plus
        // `originObj`), and that is what every POSITION reader uses —
        // `RouteUiHelpers.orderedTripPoints` tries originLat/originLon and
        // originObj before it ever parses a label.
        // An EXTRA STOP is deliberately excluded: its coordinates live ONLY in
        // the label string (no `<field>Lat`), so writing a name there would
        // drop the position off the chain. It still DISPLAYS the name.
        var isPrimary = (field === 'origin' || field === 'destination');
        var knownName = String(state[field + 'Name'] || (state[field + 'Obj'] && state[field + 'Obj'].name) || '').trim();
        var nameIsUsable = !!(knownName && !tdLooksLikeCoords(knownName));
        if (nameIsUsable) {
          if (isPrimary) state[field] = knownName;
          displayVal = knownName;
        } else {
          // Show compact coords initially; async reverse-geocode for a name.
          displayVal = lat.toFixed(2) + ', ' + lon.toFixed(2);
        }
        // The name is already resolved in that case, so there is nothing to look up.
        if (!nameIsUsable && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180
            && window.API && typeof window.API.rpc === 'function') {
          (function (inputEl, fieldName, latVal, lonVal, canvasRef, expectedCoords) {
            window.cachedRpc('reverseGeocode', { lat: latVal, lon: lonVal }, { ttl: 21600 }).then(function (name) {
  if (name && typeof name === 'string'
      && inputEl && inputEl.value === expectedCoords) {
    var st = tdGetState();
    st[fieldName] = name;
    st[fieldName + 'Name'] = name;
    inputEl.value = name;
    // Update extra destinations array if this is an extra stop.
    if (/^destination-\d+$/.test(fieldName)) {
      var destIdx = parseInt(fieldName.replace('destination-', ''), 10) - 1;
      if (st.destinations && destIdx >= 0 && destIdx < st.destinations.length) {
        st.destinations[destIdx] = name;
      }
    }
    // Persist resolved location name so subsequent auto-fills show the
    // human-readable name instead of raw coordinates.
    if (fieldName === 'origin' && typeof lat === 'number' && typeof lon === 'number') {
      try {
        var namedLoc = { lat: lat, lon: lon, name: name, locationName: name };
        if (typeof window !== 'undefined') window.userlocation = namedLoc;
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem('userlocation', JSON.stringify(namedLoc));
        }
      } catch (_) {}
    }
    tdRenderLocationPills(canvasRef, st);
    tdRefreshCompletion(canvasRef, st);
  }
})
              .catch(function () { /* keep compact coords */ });
          })(input, field, lat, lon, canvasEl, displayVal);
        }
      } else {
        // A plain name was passed — store it as the display name.
        state[field + 'Name'] = value;
      }
      input.value = displayVal;
      // If this is an extra destination, sync to state.destinations array.
      if (isExtraDest) {
        var destIdx = parseInt(field.replace('destination-', ''), 10) - 1;
        if (!state.destinations) state.destinations = [];
        while (state.destinations.length <= destIdx) state.destinations.push('');
        state.destinations[destIdx] = displayVal;
      }
      // Update the pill display to reflect the new value.
      tdRenderLocationPills(canvasEl, state);
    }
    // Toggle origin checkmark (matches mockup .li-check).
    if (field === 'origin') {
      const check = canvasEl.querySelector('#td-origin-check');
      if (check) {
        check.style.display = (value && String(value).length > 0) ? 'inline-flex' : 'none';
      }
    }
  }
  tdRefreshCompletion(canvasEl, state);
  // P3.2: debounced inspector refresh.
  tdScheduleInspectorRefresh(canvasEl);
};

globalThis.tdRefreshTrendsAndChips = function tdRefreshTrendsAndChips(canvasEl, state) {
  if (!canvasEl || !state) return;
  // Date hint — sunrise/sunset estimate. Kept as a no-op guard: the
  // #td-date-hint element was removed with the timing drawer, and the
  // canonical Time picker's sunrise/sunset pills now carry the estimate.
  tdRefreshDateHint(canvasEl, state.startDate);
};

globalThis.tdRefreshHeroChips = function tdRefreshHeroChips(canvasEl, state) {
  if (!canvasEl || !state) return;
  var container = canvasEl.querySelector('#td-hero-chips');
  if (!container) return;
  // PR-N: delegate to the canonical TripSummaryChips component — ONE
  // ordering (location → activity → crew → start → duration, matching the
  // Where → What → Who → When sections), ONE set of formatters, reused by
  // the Trip Designer, Active Trip and Dashboard. Location shows the
  // origin when the user has entered one (user request).
  if (window.TripSummaryChips && typeof window.TripSummaryChips.syncChips === 'function') {
    // durationType: the hero duration chip renders the combined
    // '⚡ Quick Trip · 2h' trip-type pill (same as the When range pill) —
    // user request. rel: the compact relative-departure chip ('SOON' /
    // 'in 3h' / 'in 5d') rides the hero row too.
    var relLabel = tdRelativeStartCompact(state.startDate);
    window.TripSummaryChips.syncChips(container, {
      location: state.origin,
      activity: state.activity,
      customActivityName: state.customActivityName,
      crew: state.crew,
      startDate: state.startDate,
      durationDays: state.durationDays,
      // The trip's SHAPE, not just its stored length: an overnight plan keeps
      // a FRACTIONAL durationDays (the distance to tomorrow's sunrise), so the
      // length alone made the hero chip promise "⚡ Quick Trip · 14h" for a
      // trip that camps (user report).
      durationSource: state.durationSource === 'overnight' ? 'overnight' : '',
      durationType: true,
      // The plan's SHAPE rides the duration chip too (user request): a round
      // trip's length is a there-and-back length, so the chip says so instead
      // of leaving 'Quick Trip · 2h' to imply a one-way plan.
      roundTrip: !!state.roundTrip,
      rel: relLabel || undefined
    });
    return;
  }
  // Fallback (sandbox without the shared component): hide every chip so
  // the row never renders empty pill chrome.
  var fallbackChips = container.querySelectorAll('.trip-chip');
  for (var f = 0; f < fallbackChips.length; f++) fallbackChips[f].hidden = true;
  container.style.display = 'none';
};

globalThis.tdRefreshHeroStart = function tdRefreshHeroStart(canvasEl, state) {
  if (!canvasEl || !state) return;
  var badge = canvasEl.querySelector('#td-hero-start');
  var dayEl = canvasEl.querySelector('#td-hero-start-day');
  var timeEl = canvasEl.querySelector('#td-hero-start-time');
  if (!badge || !dayEl || !timeEl) return;
  var valid = false;
  if (window.TripSummaryChips && typeof window.TripSummaryChips.formatStartBadge === 'function') {
    valid = !!window.TripSummaryChips.formatStartBadge(state.startDate);
  } else {
    valid = !!tdHeroStartParts(state.startDate);
  }
  if (valid) {
    var parts = tdHeroStartParts(state.startDate);
    dayEl.textContent = parts.day;
    timeEl.textContent = parts.time;
    badge.hidden = false;
    // User request: start in the past → tint the hero badge red + fix btn
    var isPast = tdWhenStartIsPast(state);
    badge.classList.toggle('td-hero-start-past', isPast);
    var heroFix = badge.querySelector('#td-hero-fix-past');
    if (heroFix) heroFix.style.display = isPast ? '' : 'none';
    if (isPast) {
      timeEl.textContent = tdResolveBadgeText('designer.badge.pastTime', '\u23F0 Past \u2022 ') + parts.time;
    }
    // Departure countdown (user request): 'in 5d' / 'in 3h' / 'in 10m' —
    // hidden once the start passes (the Fix button owns that state).
    var countEl = badge.querySelector('#td-hero-start-count');
    if (countEl) {
      var countLabel = isPast ? '' : tdCountdownLabel(state.startDate);
      countEl.hidden = !countLabel;
      if (countLabel) {
        countEl.textContent = countLabel;
        countEl.__tdCountdownIso = state.startDate;
        tdEnsureDepartureTicker();
      } else {
        delete countEl.__tdCountdownIso;
      }
    }
    // Wire the hero fix button (if present). Single canonical path:
    // tdFixPastStart updates the state store, persists the draft and
    // refreshes every surface (the old inline body only mutated the
    // in-memory proxy + toasted — the trip was never really fixed).
    var heroFixBtn = badge.querySelector('#td-hero-fix-past');
    if (heroFixBtn && !heroFixBtn.__wired) {
      heroFixBtn.__wired = true;
      heroFixBtn.addEventListener('click', function (ev) {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        if (typeof window !== 'undefined' && typeof window.tdFixPastStart === 'function') {
          window.tdFixPastStart(canvasEl);
        }
      });
    }
  } else {
    badge.hidden = true;
  }
};

globalThis.tdSnapshotField = function tdSnapshotField(field, state) {
  if (!state) return '';
  switch (field) {
    case 'activity':
      return (state.activity || '') + '|' + tdIntensityFor(state) + '|' + (state.customActivityName || '');
    case 'crew':
      return String(state.crew || '');
    case 'start':
      return (state.startDate || '') + '|' + (state.startSegment || '');
    case 'duration':
      return (typeof state.durationDays === 'number' ? String(state.durationDays) : '') + '|' + (state.durationSegment || '');
    case 'origin':
      return (state.origin || '') + '|' + (state.originName || '');
    case 'destination':
      return (state.destination || '') + '|' + (state.destinationName || '');
    case 'distance':
      return state.distance == null ? '' : String(state.distance);
    default:
      return '';
  }
};

globalThis.tdHeroChipForField = function tdHeroChipForField(field) {
  // PR-N: origin maps to the canonical location chip (TripSummaryChips).
  if (field === 'origin') return 'location';
  return (field === 'activity' || field === 'crew' || field === 'start' || field === 'duration') ? field : null;
};

globalThis.tdFlashElementSet = function tdFlashElementSet(canvasEl, fields, scope) {
  if (!canvasEl) return;
  var targets = [];
  for (var i = 0; i < fields.length; i++) {
    var field = fields[i];
    if (scope !== 'preview') {
      // Hero chip text (only chips that exist for this field). The Trip
      // Summary rows do NOT flash — user request: no amber glow on the
      // summary card (the hero chips + preview sentence keep the signal).
      var heroChip = tdHeroChipForField(field);
      if (heroChip) {
        // PR-N: canonical chip markup uses .trip-chip-txt (TripSummaryChips).
        var txts = canvasEl.querySelectorAll('#td-hero-chips [data-chip="' + heroChip + '"] .trip-chip-txt');
        for (var t = 0; t < txts.length; t++) targets.push(txts[t]);
      }
    }
    if (scope !== 'persistent') {
      var segs = canvasEl.querySelectorAll('#trip-preview .tp-accent[data-field="' + field + '"]');
      for (var s = 0; s < segs.length; s++) targets.push(segs[s]);
    }
  }
  // Global restart — stop everything already flashing so the new set
  // starts together (sync across fields and re-rendered segments).
  for (var n = 0; n < tdFlashingNodes.length; n++) {
    var prev = tdFlashingNodes[n];
    if (prev && prev.classList) {
      if (prev._tdFlashTimer) {
        clearTimeout(prev._tdFlashTimer);
        prev._tdFlashTimer = null;
      }
      prev.classList.remove('td-amber-flash');
    }
  }
  globalThis.tdFlashingNodes = [];
  for (var m = 0; m < targets.length; m++) {
    var el = targets[m];
    if (!el || !el.classList) continue;
    el.classList.add('td-amber-flash');
    tdFlashingNodes.push(el);
    (function (node) {
      // Per-node removal-timer ownership: a re-flash cancels the previous
      // timer (see the global restart above), and the timer nulls itself
      // when it fires so a stale one can't kill a new flash.
      node._tdFlashTimer = setTimeout(function () {
        node._tdFlashTimer = null;
        var idx = tdFlashingNodes.indexOf(node);
        if (idx !== -1) tdFlashingNodes.splice(idx, 1);
        if (node && node.classList) node.classList.remove('td-amber-flash');
      }, 2900);
    })(el);
  }
};

globalThis.tdFlashChangedFields = function tdFlashChangedFields(canvasEl, state) {
  if (!canvasEl || !state) return;
  var fields = ['activity', 'crew', 'start', 'duration', 'origin', 'destination', 'distance'];
  var next = {};
  for (var i = 0; i < fields.length; i++) next[fields[i]] = tdSnapshotField(fields[i], state);
  if (tdLastFlashState) {
    var changed = [];
    for (var k = 0; k < fields.length; k++) {
      if (next[fields[k]] !== tdLastFlashState[fields[k]]) changed.push(fields[k]);
    }
    if (changed.length) {
      globalThis.tdLastChangedFields = changed;
      // Skip element flashes during a programmatic fill (Reset wipe,
      // preset / Surprise / suggestion fill, draft restore) — the
      // snapshot still advances so the next manual change diffs cleanly.
      if (!tdSuppressFlash) {
        for (var c = 0; c < changed.length; c++) tdFlashTimestamps[changed[c]] = Date.now();
        // One pass for every changed field → a single synced pulse.
        tdFlashElementSet(canvasEl, changed, 'persistent');
      } else {
        // Manual-only rule: expire the re-pulse gate for any field the
        // prefill changed, so the debounced refresh can never re-pulse a
        // flash the user didn't manually trigger.
        for (var d = 0; d < changed.length; d++) tdFlashTimestamps[changed[d]] = 0;
      }
    }
  }
  globalThis.tdLastFlashState = next;
};

globalThis.tdRefreshDesignerTitle = function tdRefreshDesignerTitle(canvasEl, state) {
  if (!canvasEl || !state) return;
  var titleEl = canvasEl.querySelector('#td-title');
  if (!titleEl) return;
  var name = String(state.tripName || '').trim();
  // 'Outing' (the duration-only mount seed) and 'My Adventure' (the
  // empty-form fallback) are placeholders, not names — keep the default
  // heading for those. An auto-generated name only drives the title when
  // it is based on real user signals (activity / destination / duration);
  // the home-origin-only placeholder ('Outing in Madrid') stays hidden so
  // a fresh Spanish mount never leaks English text into the header.
  var official = (name && name !== 'Outing' && name !== 'My Adventure'
    && (name !== tdAutoTripName || tdAutoNameHasSignals(state))) ? name : '';
  if (official) {
    if (titleEl.textContent !== official) {
      titleEl.textContent = official;
      // Drop data-i18n so a translation pass can never clobber the name.
      titleEl.removeAttribute('data-i18n');
    }
  } else if (titleEl.getAttribute && titleEl.getAttribute('data-i18n') === null) {
    // The title was swapped to a name before and the name is gone →
    // restore the default heading. Only fires when WE removed data-i18n
    // (a fresh mount keeps the locale-correct translated heading).
    titleEl.textContent = tdResolveBadgeText('designer.header.title', 'YOUR NEXT ADVENTURE');
    titleEl.setAttribute('data-i18n', 'designer.header.title');
  }
};

globalThis.tdWireEnvRefresh = function tdWireEnvRefresh(card) {
  // Collapse/expand toggle — canonical chevron + .collapsed pattern (the
  // card used to be a native <details>/<summary>; removed so only the
  // shared .td-sec-chevron toggle exists, matching the form sections and the
  // sun / lunar / offline / Quick Risks cards). The chevron is decorative and
  // CSS rotates it off .collapsed, so the head is the only control to wire:
  // clicks landing on the head's action buttons are ignored below.
  var toggleHdr = card.querySelector('#td-env-head-toggle');
  if (toggleHdr && !toggleHdr._wired) {
    toggleHdr._wired = true;
    toggleHdr.addEventListener('click', function (e) {
      // Ignore clicks that land on the inner action buttons (forecast /
      // date) — they own their own handlers.
      if (e && e.target && e.target.closest && e.target.closest('button')) return;
      tdToggleEnvCard(card);
    });
    toggleHdr.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        tdToggleEnvCard(card);
      }
    });
  }
  // Full view → open the full forecast as a right-side panel. The control is
  // the canonical widget-chrome ⛶ (`wam-expand`), not a glyph of this card's
  // own (user request: "replace the ⛅ for the canonical expand button"); the
  // ACTION is unchanged — the canonical globalOpenWidgetFullPanel seam mounts
  // the ForecastFull widget in the right inspector, falling back to mounting
  // ForecastFull directly when that seam is absent. Same shape the widget
  // chrome's own expand handler uses (WidgetActionMenu).
  var fcBtn = card.querySelector('#td-env-forecast-btn');
  if (fcBtn && !fcBtn._wired) {
    fcBtn._wired = true;
    fcBtn.addEventListener('click', function () {
      try {
        if (typeof window !== 'undefined' && typeof window.globalOpenWidgetFullPanel === 'function') {
          window.globalOpenWidgetFullPanel('Forecast');
          return;
        }
        if (typeof window !== 'undefined' && window.globalRightInspector &&
            typeof window.globalRightInspector.mountPanel === 'function') {
          window.globalRightInspector.mountPanel('ForecastFull');
        }
      } catch (_) { /* best-effort */ }
    });
  }
  // Header refresh controls → the forced refresh (user request: "if stale we
  // need to tint this yellow and if click it should refresh", then "trip's
  // condition's card, we need a refresh button"). TWO buttons reach ONE action:
  // the amber Stale chip (status copy that is also refreshable) and the head's
  // persistent ↻ beside the ⛅ forecast button. The body ↻ was removed from the
  // location row. The chip must stay VISIBLE (it is status copy), so it is
  // DISABLED — never hidden — when there is no live forecast to refresh: demo
  // payloads read as stale too, and a refresh there could only be a dead
  // affordance.
  var staleBtn = card.querySelector('#td-env-stale-badge');
  var headRefresh = card.querySelector('#td-env-head-refresh');
  /* THE REFRESH ACTION, ONE OWNER. The card has three entrances to it — the
     header Stale chip, the header ↻ and the button inside the empty strip — and
     they are the SAME action: refresh the trip (the cells that are missing or
     stale, plus the place the card is showing), falling back to the place-level
     fetch. Three copies of that sequence is how the second one drifts.
     The strip's button exists because the strip tells the user to refresh
     (user report: "there is not refresh button"): the chip is visible only when
     a payload is `stale` or the trip has gaps, and a card with NO payload has
     neither — so the one control the copy pointed at was not on screen. An
     affordance that only exists in one of the two states it describes is the
     defect, not the copy. The head ↻ answers the same defect for the OTHER
     state: a perfectly fresh payload with nothing to report is exactly when a
     user decides to re-fetch anyway. */
  function _tdEnvDoRefresh() {
    // The state THIS card was rendered from, not the designer's store.
    // `tdRefreshEnvironmentPreview` stamps it on the card, and the SAME card is
    // mounted by the Briefing and the Active Trip, where tdGetState() is the
    // designer's (often empty) store — reading it here made the ↻ and the
    // empty-strip Refresh a silent no-op on those surfaces (user report
    // 2026-11-17: "refresh here doesn't work … cta doesn't seem to work").
    var state = card.__tdEnvState || ((typeof tdGetState === 'function') ? tdGetState() : null);
    // Every refresh refreshes the WHOLE trip: the route cells that are missing
    // or stale (never the fresh ones — which is what makes a second press free)
    // plus the place the card is showing. A null return means the trip-wide seam
    // declined (not live, no transport), so the place-level fetch keeps the old
    // behaviour there.
    if (typeof tdEnvRefreshTripForecast === 'function') {
      try {
        if (tdEnvRefreshTripForecast(null, state)) return;
      } catch (_) { /* fall through to the place-level fetch */ }
    }
    if (state && state.origin && typeof tdRefreshForecastForLocation === 'function') {
      tdRefreshForecastForLocation(null, state, true);
    }
  }
  if (staleBtn && !staleBtn._wired) {
    staleBtn._wired = true;
    // The chip's LABEL, its visibility and its disabled state belong to the
    // renderer (they are re-derived on every paint from the freshness state and
    // the trip's own coverage); this wiring owns only what a CLICK does.
    staleBtn.addEventListener('click', function (e) {
      // The chip lives inside the card's toggle header — keep the click from
      // also collapsing the card (the header handler also skips <button>s).
      if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
      _tdEnvDoRefresh();
    });
  }
  /* The head ↻. Same one action, and the same ownership rule: the RENDER pass
     decides whether it is offered (`tdEnvRefreshControls().enabled`) and whether
     it is mid-fetch (`data-busy`, from the app's own in-flight marker), so this
     wiring must write neither — a press that flipped `hidden`/`disabled` here
     would be a second owner for both. */
  if (headRefresh && !headRefresh._wired) {
    headRefresh._wired = true;
    headRefresh.addEventListener('click', function (e) {
      if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
      _tdEnvDoRefresh();
    });
  }
  /* The empty strip's own button. Wired the same way (a real <button>, so no
     keydown shim), and its own LABEL/visibility belong to the renderer for the
     same reason the chip's do. */
  var emptyRefresh = card.querySelector('#td-env-empty-refresh');
  if (emptyRefresh && !emptyRefresh._wired) {
    emptyRefresh._wired = true;
    emptyRefresh.addEventListener('click', function (e) {
      if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
      _tdEnvDoRefresh();
    });
  }
  // Demo-data badge → canonical API-key config flow (user request: same
  // behavior as the widgets). Click OR Enter/Space opens the key config;
  // stopPropagation keeps the click from collapsing the card (the badge
  // lives inside the toggle header). The badge content is re-rendered by
  // tdEnvRenderDemoBadge on every refresh, so the slot is re-wired each
  // pass (no _wired latch on the dynamic inner badge).
  var demoSlot = card.querySelector('#td-env-demo-badge');
  if (demoSlot && !demoSlot._wired) {
    demoSlot._wired = true;
    demoSlot.addEventListener('click', function (e) {
      var badge = e && e.target && e.target.closest ? e.target.closest('.plugin-demo-badge') : null;
      if (!badge) return;
      if (e.stopPropagation) e.stopPropagation();
      if (e.preventDefault) e.preventDefault();
      tdOpenWeatherApiKeyConfig();
    });
    demoSlot.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      var badge = e && e.target && e.target.closest ? e.target.closest('.plugin-demo-badge') : null;
      if (!badge) return;
      if (e.stopPropagation) e.stopPropagation();
      if (e.preventDefault) e.preventDefault();
      tdOpenWeatherApiKeyConfig();
    });
  }
};

globalThis.tdRefreshDateHint = function tdRefreshDateHint(canvasEl, iso) {
  if (!canvasEl) return;
  var hint = canvasEl.querySelector('#td-date-hint');
  if (!hint) return;
  if (!iso) {
    hint.textContent = tdResolveBadgeText('designer.when.pickFuture', '📅 Pick a future date');
    return;
  }
  var d = new Date(iso);
  if (isNaN(d.getTime())) {
    hint.textContent = '📅 ' + iso;
    return;
  }
  var sun = tdComputeSunTimes(d);
  // Sunrise/sunset minutes → "HH:MM".
  var fmt = function (mins) {
    var hh = Math.floor(mins / 60) % 24;
    var mm = mins % 60;
    return String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
  };
  hint.textContent = '📅 ' + tdFormatDate(iso) +
    '  ·  ⛅ Sunrise ' + fmt(sun.sunrise) + ' · sunset ' + fmt(sun.sunset) + ' (approx)';
};

globalThis.tdInspRefreshWeight = function tdInspRefreshWeight(inspRoot, state) {
  var wt = 0;
  var hasActivity = !!state.activity;
  if (hasActivity) {
    wt = tdEstimateWeight(state);
    tdInspSetText(inspRoot, 'insp-wt-val', '~' + wt + ' kg');
    tdInspSetText(inspRoot, 'insp-wt-text', 'Estimated from trip profile. Refining with your gear closet…');
    // T.7: fire-and-forget async fetch from GearRepository for real weight.
    // Shows heuristic immediately, then overwrites when real data arrives.
    // Race guard: snapshot the current activity+duration so the callback
    // can bail if the user changed the form while the fetch was in flight.
    var wtSnapActivity = state.activity;
    var wtSnapDuration = state.durationDays;
    try {
      if (typeof window !== 'undefined' && window.GearRepository &&
          typeof window.GearRepository.getMasterGearValues === 'function') {
        window.GearRepository.getMasterGearValues().then(function (items) {
          // Race guard: if the user changed activity/duration since we
          // started the fetch, the callback is stale — skip the write.
          var cur = (typeof window !== 'undefined') ? window.__tripDesignerState : null;
          if (cur && (cur.activity !== wtSnapActivity || cur.durationDays !== wtSnapDuration)) return;
          if (!items || !items.length) return;
          var totalG = 0;
          for (var i = 0; i < items.length; i++) {
            totalG += (items[i].weight || 0);
          }
          var realKg = Math.round(totalG / 100) / 10;
          if (realKg > 0) {
            tdInspSetText(inspRoot, 'insp-wt-val', realKg + ' kg');
            tdInspSetText(inspRoot, 'insp-wt-text', 'From your saved gear closet (' + items.length + ' items). Final weight locks at CREATE TRIP when we generate the full pack list.');
          }
        }).catch(function () {
          tdInspSetText(inspRoot, 'insp-wt-text', 'Based on trip profile estimate. Add gear to your closet for a real weight.');
        });
      } else {
        tdInspSetText(inspRoot, 'insp-wt-text', 'Based on trip profile estimate. Add gear to your closet for a real weight.');
      }
    } catch (_) { /* best-effort */ }
  } else {
    tdInspSetText(inspRoot, 'insp-wt-val', '— kg');
    tdInspSetText(inspRoot, 'insp-wt-text', 'Select an activity to see an estimated carry weight.');
  }
};
