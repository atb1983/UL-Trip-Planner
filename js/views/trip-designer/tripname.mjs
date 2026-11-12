/* tripname.mjs — TripDesigner helpers (split from misc.mjs).
 * Functions attach to globalThis; shared state lives in ./state.mjs.
 */

globalThis.tdTodayISO = function tdTodayISO() {
  var d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')
    + '-' + String(d.getDate()).padStart(2, '0');
};;

globalThis.tdAutoNameHasSignals = function tdAutoNameHasSignals(state) {
  if (!state) return false;
  if (state.activity) return true;
  var dest = state.destinationName || state.destination || '';
  if (dest && !tdLooksLikeCoords(dest)) return true;
  return (typeof state.durationDays === 'number' && state.durationDays !== 0.1);
};;

globalThis.tdAutoGenerateTripName = function tdAutoGenerateTripName(canvasEl, state) {
  if (!canvasEl || !state) return;
  // Reset = blank slate: do NOT re-fill a generated name right after Reset.
  // (tdClearForm sets this; it is re-enabled when the user types or picks a
  // starting point that supplies an explicit trip name.)
  if (tdAutoNameDisabled) return;
  // A name the user (or a hand-off) OWNS is never re-derived: `tripNameAuto`
  // false with a value means this is not the placeholder. STATE is the
  // authority here, not the input's current text — starting a trip from a
  // calendar event restores the event's title into state, and a paint that
  // has not reached the field yet must not let the autofill derive a new name
  // over it (user request: "the trip designer shouldn't auto generate the
  // name in this scenario"). Typing clears the flag only by marking the name
  // user-owned, which keeps this guard; Reset blanks the name, which lifts it.
  if (state.tripName && state.tripNameAuto === false) return;
  var nameInput = canvasEl.querySelector('#td-trip-name');
  if (!nameInput) return;
  // Never override a user-typed name — but DO keep regenerating while the
  // field still holds the previous AUTO-generated name (e.g. the mount's
  // 'Outing'), so the official name grows as activity, destination and
  // duration get filled in (user request: improve the autofill).
  var currentVal = nameInput.value.trim();
  if (currentVal.length > 0 && currentVal !== tdAutoTripName) return;
  // Blank-slate re-entry (Reset / leaving the designer): the stale DOM may
  // still hold the previous auto-name while the form is blank — never
  // regenerate a placeholder onto a fresh trip. (On a true first mount
  // BOTH are empty, so generation still runs.)
  if (currentVal.length > 0 && currentVal === tdAutoTripName && !tdAutoNameHasSignals(state)) return;

  var parts = [];

  // ── Activity label ──
  var activityLabels = {
    walk:  { adj: 'Leisurely', name: 'Walk' },
    hike:  { adj: 'Scenic',    name: 'Hike' },
    run:   { adj: 'Trail',     name: 'Run' },
    cycle: { adj: 'Cycle',     name: 'Ride' },
  };
  var act = state.activity;
  var actInfo = act ? activityLabels[act] : null;
  // Custom activity: use the user's own custom-activity name when set;
  // otherwise fall back to the intensity adjective.
  if (!actInfo && act === 'custom') {
    var customActivityName = String(state.customActivityName || '').trim();
    if (customActivityName && !tdLooksLikeCoords(customActivityName)) {
      actInfo = { adj: '', name: customActivityName };
    } else if (typeof tdIntensityFor === 'function') {
      var customIntensity = tdIntensityFor(state);
      var intensityAdj = { low: 'Casual', mod: 'Adventure', high: 'Intensive' };
      actInfo = { adj: intensityAdj[customIntensity] || 'Custom', name: 'Activity' };
    }
  }
  var actName = actInfo ? (actInfo.adj + ' ' + actInfo.name).trim() : '';

  // ── Location — destination FIRST (the trip goes TO somewhere; the
  // origin is usually the user's own home / 'My Location'). Named
  // reverse-geocoded values win; raw coords and generic placeholders are
  // filtered out; only the first segment (before comma/colon/dash) is kept
  // for a clean short name.
  function _tripNameLocation(nameVal, rawVal) {
    var loc = '';
    if (nameVal && !tdLooksLikeCoords(nameVal)) loc = nameVal;
    else if (rawVal && !tdLooksLikeCoords(rawVal) && rawVal !== 'My Location' && rawVal !== 'Current Location') loc = rawVal;
    var short = loc ? String(loc).split(/[,:;\-–—]/)[0].trim() : '';
    if (short && /^-?\d+\.?\d*$/.test(short)) short = '';
    return short;
  }
  var destShort = _tripNameLocation(state.destinationName, state.destination);
  var originShort = _tripNameLocation(state.originName, state.origin);

  // ── Duration label ──
  var durLabel = '';
  if (typeof state.durationDays === 'number' && state.durationDays >= DURATION_MIN) {
    if (state.durationDays < 1) {
      durLabel = 'Outing';
    } else if (state.durationDays <= 1) {
      durLabel = 'Day Trip';
    } else if (state.durationDays <= 3) {
      durLabel = 'Weekend';
    } else {
      durLabel = 'Expedition';
    }
  }

  // ── Build the official trip name — most descriptive pattern first ──
  if (actName && destShort) {
    // "Scenic Hike to Summit Ridge"
    parts.push(actName, 'to', destShort);
  } else if (actName && originShort) {
    // act + in + origin, e.g. "Hike in Barcelona"
    parts.push(actName, 'in', originShort);
  } else if (durLabel && destShort) {
    // dur + in + dest, e.g. "Weekend in Summit Ridge"
    parts.push(durLabel, 'in', destShort);
  } else if (durLabel && originShort) {
    // dur + in + origin, e.g. "Weekend in Barcelona"
    parts.push(durLabel, 'in', originShort);
  } else if (actName && durLabel) {
    // act + dur, e.g. "Hike Day Trip"
    parts.push(actName, durLabel);
  } else if (actName) {
    // act only, e.g. "Hike"
    parts.push(actName);
  } else if (destShort) {
    // dest + Adventure, e.g. "Summit Ridge Adventure"
    parts.push(destShort, 'Adventure');
  } else if (originShort) {
    // origin + Adventure, e.g. "Barcelona Adventure"
    parts.push(originShort, 'Adventure');
  } else if (durLabel) {
    // dur only, e.g. "Day Trip"
    parts.push(durLabel);
  } else {
    parts.push('My', 'Adventure');
  }

  var generatedName = parts.join(' ');
  // Cap at 60 chars (matches maxlength on the input)
  if (generatedName.length > 60) {
    generatedName = generatedName.substring(0, 57) + '...';
  }

  nameInput.value = generatedName;
  state.tripName = generatedName;
  // Mark the name as AUTO-GENERATED (placeholder, not the user's name) so
  // consumers — the trip archive + PDF export — can skip it and fall back
  // to the real name / activity / place (user report: the export titled
  // itself "Leisurely Walk Weekend"). Cleared as soon as the user types
  // (tdWireDetails input handler).
  state.tripNameAuto = true;
  globalThis.tdAutoTripName = generatedName;
};;
